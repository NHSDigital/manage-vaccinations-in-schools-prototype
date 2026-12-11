import {
  AuditEventType,
  PatientStatus,
  PreScreenQuestion,
  RegistrationStatus,
  SessionType,
  VaccinationOutcome,
  VaccinationProtocol,
  VaccineCriteria
} from '../enums.js'
import { PatientSession, Programme, User, Vaccination } from '../models.js'
import { getAccountVaccineMethods } from '../utils/account.js'
import { formatDate, today } from '../utils/date.js'
import { getAdditionalNeeds } from '../utils/feature-flags.js'
import { saveAndRedirect } from '../utils/redirect.js'
import { getPossibleVaccinators } from '../utils/vaccination.js'

export const patientSessionController = {
  /**
   * @type {RequestParamHandler}
   */
  read(request, response, next, nhsn) {
    const { programme_id, session_id } = request.params
    const { __, account } = response.locals
    const { data } = request.session

    const patientSession = PatientSession.findAll(data).find(
      (patientSession) =>
        patientSession.session_id === session_id &&
        patientSession.programme_id === programme_id &&
        patientSession.patient.nhsn === nhsn
    )

    const registeredNurseUsers = User.findAll(data).filter(
      (user) => user.isRegisteredNurse
    )

    const { clinicAppointment, patient, patientProgramme, programme, session } =
      patientSession

    const vaccinated = patientSession.siblingPatientSessions.find(
      ({ patientProgramme }) => patientProgramme.isVaccinated
    )

    const due = patientSession.siblingPatientSessions.filter(
      (patientSession) => patientSession.canRecordSessionOutcome
    )

    const vaccineMethods = getAccountVaccineMethods(account, patientSession)

    // Do HCAs give this programme under a VGD in this session?
    const hcasUseVgd =
      session.getHCAProtocolFor(programme.id) === VaccinationProtocol.VGD

    // People who can give the vaccine, if the person recording it hands over
    const vaccinatorPool = getPossibleVaccinators(
      session,
      patientProgramme,
      account
    )

    response.locals.options = {
      // Show outstanding vaccinations
      showOutstandingVaccinations: vaccinated && due.length > 1,
      // Send a request to give consent (if none sent for this session yet,
      // including where a refusal stopped it, or the last one failed)
      canRequest: patientProgramme.canSendConsentRequestForSession(session),
      // Send a reminder to give consent (if no response since the request)
      canRemind: patientProgramme.canSendConsentReminderForSession(session),
      // Perform Gillick assessment
      canGillick:
        account.isRegisteredNurse &&
        session.isActive &&
        !vaccinated &&
        !patientProgramme.consentGiven &&
        patientProgramme.usesParentalConsentForSession(session),
      // Perform triage
      canTriage: account.isRegisteredNurse,
      // Patient needs triage
      needsTriage: patientProgramme.status === PatientStatus.Triage,
      // Patient already triaged
      hasTriage: patientProgramme.triageNotes.length > 0,
      hasInstruction:
        session.hasPsdProtocolFor(patientProgramme) &&
        patientProgramme.hasInstruction,
      canAssess:
        account.isRegisteredNurse ||
        (account.isHCA &&
          session.hasPsdProtocolFor(patientProgramme) &&
          patientProgramme.hasInstruction),
      canRegister: session.hasRegistration && session.isActive,
      canRecord:
        vaccineMethods.includes(patientProgramme.vaccine?.method) &&
        patientSession.canRecordSessionOutcome &&
        session.isActive,
      canRecordInjectionSite:
        patientProgramme.vaccine?.criteria !== VaccineCriteria.Intranasal,
      mustRecordAssessingNurse: account.isHCA && hcasUseVgd,
      // Nurse can assess the child, then hand over to someone else who can give the
      // vaccine under a VGD
      canHandOver:
        account.isRegisteredNurse &&
        vaccinatorPool.some(({ uid }) => uid !== account.uid)
    }

    response.locals.vaccinatorPool = vaccinatorPool

    // Extra info about the consent reminders sent so far
    if (response.locals.options.canRemind) {
      const { count, lastSentAt } =
        patientProgramme.getConsentRemindersSummaryForSession(session)
      response.locals.consentRemindersSent = count

      if (count > 0) {
        const formattedDate = formatDate(lastSentAt, {
          dateStyle: 'long'
        })
        response.locals.lastConsentReminderDate = `Last reminder sent on ${formattedDate}`
      }
    }

    // Vaccinator has permission to record using the alternative vaccine
    // and patient has consent to vaccinate using the alternative vaccine
    response.locals.canGiveInjectionInsteadOfNasalSpray =
      vaccineMethods.includes(programme.alternativeVaccine?.method) &&
      patientProgramme.canGiveInjectionInsteadOfNasalSpray

    const view = request.path.split('/').at(-1)
    const isCurrent = (view, siblingPatientSession) =>
      !['appointment', 'events'].includes(view) &&
      siblingPatientSession.programme_id === programme_id
    response.locals.navigationItems = [
      ...(session.type === SessionType.Clinic
        ? [
            {
              text: __('patientSession.appointment.title'),
              href:
                view !== 'appointment' && `${patientSession.uri}/appointment`,
              current: view === 'appointment'
            }
          ]
        : []),
      ...patientSession.siblingPatientSessions.map((siblingPatientSession) => ({
        ...(siblingPatientSession.patientProgramme.isVaccinated && {
          icon: 'tick'
        }),
        text: siblingPatientSession.programme.name,
        href:
          !isCurrent(view, siblingPatientSession) && siblingPatientSession.uri,
        current: isCurrent(view, siblingPatientSession)
      })),
      {
        text: __('patientSession.events.title'),
        href: view !== 'events' && `${patientSession.uri}/events`,
        current: view === 'events'
      }
    ]

    response.locals.programmeItems = [
      ...patientSession.siblingPatientSessions.map((patientSession) => ({
        text: patientSession.programme.name,
        value: patientSession.programme_id
      }))
    ]

    response.locals.referrer = patientSession.uri
    response.locals.patientProgramme = patientProgramme
    response.locals.patientSession = patientSession
    response.locals.patient = patient
    response.locals.programme = programme
    response.locals.session = session
    response.locals.clinicAppointment = clinicAppointment
    response.locals.registeredNurseUsers = registeredNurseUsers

    // Use different values for pre-screening questions
    // `IsWell` and `IsPregnant` should persist per patient
    response.locals.preScreenQuestionItems =
      patientProgramme.vaccine &&
      Object.entries(patientProgramme.vaccine.preScreenQuestions).map(
        ([key, text]) => {
          let value = `${programme.id}-${key}`
          if (text === PreScreenQuestion.IsWell) {
            value = `${nhsn}-is-well`
          } else if (text === PreScreenQuestion.IsPregnant) {
            value = `${nhsn}-is-pregnant`
          }

          return { text, value }
        }
      )

    next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  show(request, response) {
    const view = request.params.view || 'show'

    response.locals.additionalNeedsFeatureFlag = getAdditionalNeeds()

    return response.render(`patient-session/${view}`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  readForm(request, response, next) {
    const { referrer } = request.session
    const { patientSession, session } = response.locals

    // Show back link to referring page, else patient session page
    response.locals.back =
      referrer ||
      (session.type === SessionType.Clinic
        ? `${patientSession.uri}/appointment`
        : patientSession.uri)

    return next()
  },

  /**
   * @param {string} type - Form type
   * @returns {RequestHandler<Record<string, string>>} Request handler
   */
  showForm(type) {
    return (request, response) => {
      const { view } = request.params

      response.render(`patient-session/form/${view}`, { type })
    }
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  register(request, response) {
    const { register } = request.body.patientSession
    const { data } = request.session
    const { __, account, patientSession, session, back } = response.locals

    patientSession.registerAttendance(
      {
        createdBy_uid: account.uid
      },
      register
    )

    if (
      register === RegistrationStatus.Absent &&
      ![PatientStatus.Consent, PatientStatus.SelfConsent].includes(
        patientSession.patientProgramme.status
      )
    ) {
      // Record vaccination outcome as absent if safe to vaccinate
      const programme = Programme.findOne(session.programme_ids[0], data)
      const vaccination = Vaccination.create(
        {
          location: session.location.name,
          locationType: session.locationType,
          outcome: VaccinationOutcome.Absent,
          patient_uuid: patientSession.patient_uuid,
          programme_id: programme.id,
          session_id: session.id,
          vaccine_snomed: patientSession.patientProgramme.vaccine.snomed,
          createdAt: today(10),
          createdBy_uid: account.uid,
          administeredAt: today(10),
          administeredBy_uid: account.uid,
          ...(session.clinic_id && {
            clinic_id: session.clinic_id
          }),
          ...(session.school_id && {
            school_id: session.school_id
          })
        },
        data
      )

      patientSession.patient.recordVaccination(
        Vaccination.findOne(vaccination.uuid, data)
      )
    }

    request.flash(
      'message',
      __(`patientSession.registration.success.${patientSession.register}`, {
        patientSession
      })
    )

    return saveAndRedirect(request, response, back)
  },

  /**
   * @param {string} type - Form type
   * @returns {RequestHandler<Record<string, string>>} Request handler
   */
  gillick(type) {
    return (request, response) => {
      const { gillick } = request.body.patientSession
      const { data } = request.session
      const { __, account, back, patientSession } = response.locals

      if (type === 'edit') {
        gillick.updatedAt = today()
      }

      gillick.createdBy_uid = account.uid

      request.flash('success', __(`patientSession.gillick.${type}.success`))

      patientSession.assessGillick(gillick)

      // Clean up session data
      delete data.patientSession?.gillick

      saveAndRedirect(request, response, back)
    }
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  preScreen(request, response) {
    const { preScreen } = request.body
    const { data } = request.session
    const { patientSession, programme } = response.locals

    // Pre-screen interview
    patientSession.preScreen({
      note: preScreen.note,
      createdBy_uid: preScreen.assessedBy_uid
    })

    // Pre-screening outcome is to vaccinate with the alternative vaccine
    patientSession.hasAlternativeVaccine = preScreen.ready === 'alternative'

    // Update patient session
    PatientSession.update(patientSession.uuid, patientSession, data)

    return saveAndRedirect(
      request,
      response,
      `${programme.uri}/vaccinations/new?patientSession_uuid=${patientSession.uuid}`
    )
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  request(request, response) {
    const { __, account, back, patient, patientSession } = response.locals

    patient.requestConsent(patientSession, account.uid)

    request.flash(
      'success',
      __('patientSession.request.success', {
        contactRelationship: patient.contactRelationships[0]
      })
    )

    return saveAndRedirect(request, response, back)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  remind(request, response) {
    const { account, back, patient, patientSession } = response.locals

    patientSession.sendConsentReminder(
      {
        createdBy_uid: account.uid
      },
      patient.contactRelationships[0]
    )

    return saveAndRedirect(request, response, back)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  note(request, response) {
    let { note, type, programme_ids } = request.body
    const { data } = request.session
    const { __, account, back, patientSession } = response.locals

    programme_ids = Array.isArray(programme_ids)
      ? programme_ids
      : [programme_ids]

    patientSession.saveNote({
      note,
      type,
      createdBy_uid: account.uid,
      session_id:
        type === AuditEventType.SessionNote && patientSession.session_id,
      programme_ids: type === AuditEventType.ProgrammeNote && programme_ids
    })

    // Clean up session data
    delete data.note

    request.flash(
      'success',
      __(`patientSession.notes.new.success`, { patientSession })
    )

    return saveAndRedirect(request, response, back)
  }
}

/**
 * @import { RequestHandler, RequestParamHandler } from 'express'
 */
