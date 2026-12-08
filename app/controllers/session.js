import prototypeFilters from '@x-govuk/govuk-prototype-filters'
import wizard from '@x-govuk/govuk-prototype-wizard'
import _ from 'lodash'

import {
  AcademicYear,
  ClinicType,
  InstructionMethod,
  InstructionStatus,
  PatientSchoolStatus,
  PatientStatus,
  ProgrammeType,
  PsdUsage,
  RecordVaccineCriteria,
  RegistrationStatus,
  SchoolPhase,
  SessionAttendance,
  SessionPresetName,
  SessionPresets,
  SessionStatus,
  SessionType,
  VaccinationProtocol,
  VaccineMethod
} from '../enums.js'
import {
  Clinic,
  ClinicBooking,
  DefaultBatch,
  PatientSession,
  Programme,
  School,
  Session,
  Team
} from '../models.js'
import { getAccountVaccineMethods } from '../utils/account.js'
import {
  convertIsoDateToObject,
  getDateValueDifference,
  today
} from '../utils/date.js'
import { getAdditionalNeeds } from '../utils/feature-flags.js'
import { getResults, getPagination } from '../utils/pagination.js'
import { saveAndRedirect } from '../utils/redirect.js'
import { getSessionYearGroups } from '../utils/session.js'
import {
  formatTime,
  formatYearGroup,
  stringToArray,
  stringToBoolean
} from '../utils/string.js'
import { getFilterParams } from '../utils/url.js'

export const sessionController = {
  /**
   * @type {RequestParamHandler}
   */
  read(request, response, next, session_id) {
    const { view } = request.params
    const { data } = request.session
    const { __, account } = response.locals

    const session = Session.findOne(session_id, data)
    response.locals.session = session

    // School users can only see the children in a session and non-responders
    if (
      session &&
      account.isSchoolUser &&
      ![`/${session_id}/patients`, `/${session_id}/no-response`].includes(
        request.path
      )
    ) {
      return response.redirect(`${session.uri}/patients`)
    }

    if (session && !session.isUnplanned) {
      response.locals.defaultBatches = DefaultBatch.findAll(data).filter(
        (defaultBatch) => defaultBatch.session_id === session_id
      )

      response.locals.navigationItems = [
        ...(!account.isSchoolUser
          ? [
              {
                text: __('session.show.label'),
                href: view !== undefined && session.uri,
                ...(session.unmatchedConsents.length && { icon: 'alert' }),
                current: view === undefined
              }
            ]
          : []),
        ...(session.type === SessionType.Clinic &&
        session.clinicType !== ClinicType.DropIn
          ? [
              {
                text: __('session.appointments.label'),
                href: view !== 'appointments' && `${session.uri}/appointments`,
                current: view === 'appointments'
              }
            ]
          : []),
        ...(session.type !== SessionType.Clinic ||
        session.clinicType !== ClinicType.DropIn ||
        [
          SessionStatus.Active,
          SessionStatus.Completed,
          SessionStatus.Closed
        ].includes(session.status)
          ? [
              {
                text: account.isSchoolUser
                  ? __('session.patientsSchoolUser.label')
                  : __('session.patients.label'),
                href: view !== 'patients' && `${session.uri}/patients`,
                current: view === 'patients'
              }
            ]
          : []),
        ...(!account.isSchoolUser && session.psdUsage !== PsdUsage.None
          ? [
              {
                text: __('session.instructions.label'),
                href: view !== 'instructions' && `${session.uri}/instructions`,
                current: view === 'instructions'
              }
            ]
          : []),
        ...(!account.isSchoolUser && session.isActive
          ? [
              {
                text: __('session.record.label'),
                href: view !== 'record' && `${session.uri}/record`,
                current: view === 'record'
              }
            ]
          : []),
        ...(account.isSchoolUser
          ? [
              {
                text: __('session.no-response.label'),
                href: view !== 'no-response' && `${session.uri}/no-response`,
                current: view === 'no-response'
              }
            ]
          : [])
      ]
    }

    next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  readAll(request, response, next) {
    const { data } = request.session
    const { account } = response.locals

    const team = Team.findOne(account.team_id, data)

    const sessions = Session.findAll(data).filter(
      (session) =>
        team.schools.some((school) => session.school_id === school.id) ||
        team.clinics.some((clinic) => session.clinic_id === clinic.id) ||
        session.type === SessionType.Home
    )

    const scheduledClinics = sessions.filter(
      (session) =>
        session.type === SessionType.Clinic &&
        session.status === SessionStatus.Planned
    )

    response.locals.sessions = sessions
    response.locals.clinicsAreScheduled = scheduledClinics.length > 0

    return next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  show(request, response) {
    let { view } = request.params

    if (
      ['instructions', 'no-response', 'patients', 'record'].includes(
        String(view)
      )
    ) {
      view = 'patients'
    } else if (!view) {
      view = 'show'
    }

    response.locals.additionalNeedsFeatureFlag = getAdditionalNeeds()

    return response.render(`session/${view}`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  new(request, response) {
    const { data } = request.session
    const { account } = response.locals

    const session = Session.create(
      {
        createdBy_uid: account.uid
      },
      data.wizard
    )

    return saveAndRedirect(request, response, `${session.uri}/new/type`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  list(request, response) {
    const { programme_id, q } = request.query
    const { data } = request.session
    const { sessions } = response.locals
    const { currentAcademicYear, isRollover } = response.app.locals

    let results = sessions

    // Query
    if (q) {
      results = results.filter((session) =>
        session.tokenized.includes(String(q).toLowerCase())
      )
    }

    // Convert programme IDs into an array of IDs
    let programme_ids
    if (programme_id) {
      programme_ids = Array.isArray(programme_id)
        ? programme_id
        : [programme_id]
    }

    // Filter by programme
    if (programme_id) {
      results = results.filter((session) =>
        session.programme_ids.some((id) => programme_ids.includes(id))
      )
    }

    // Filter defaults
    const filters = {
      academicYear: request.query?.academicYear || currentAcademicYear,
      status: request.query?.status || 'none',
      type: request.query?.type || 'none',
      clinicType: request.query?.clinicType || 'none'
    }

    // Filter by academic year
    results = results.filter(
      ({ academicYear }) => academicYear === Number(filters.academicYear)
    )

    // Filter by status
    if (filters.status !== 'none') {
      results = results.filter(({ status }) => status === filters.status)
    }

    // Filter by type
    if (filters.type !== 'none') {
      results = results.filter(({ type }) => type === filters.type)

      // Filter clinics by clinic type
      if (
        filters.type === SessionType.Clinic &&
        filters.clinicType !== 'none'
      ) {
        results = results.filter(
          ({ clinicType }) => clinicType === filters.clinicType
        )
      }
    }

    // Sort
    results = results.sort((a, b) => getDateValueDifference(a.date, b.date))

    // Results
    response.locals.results = getResults(results, request.query, 40)
    response.locals.pages = getPagination(results, request.query, 40)

    // Academic year options
    response.locals.academicYearItems =
      isRollover &&
      Object.entries(AcademicYear)
        .slice(-2)
        .map(([value, text]) => ({
          text,
          value,
          checked: filters.academicYear === value
        }))

    const programmesMap = new Map()
    sessions
      .filter((session) => session.academicYear === filters.academicYear)
      .flatMap((session) => session.programmes || [])
      .forEach((programme) => {
        programmesMap.set(programme.id, programme)
      })

    const programmes = [...programmesMap.values()]

    // Programme filter options
    if (programmes.length > 1) {
      response.locals.programmeItems = programmes
        .map((programme) => ({
          text: programme.name,
          value: programme.id,
          checked: programme_ids?.includes(programme.id) ?? false
        }))
        .sort((a, b) => a.text.localeCompare(b.text))
    }

    // Clean up session data
    delete data.q
    delete data.academicYear
    delete data.programme_id
    delete data.status
    delete data.type

    return response.render('session/list', { sessions })
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  filter(request, response) {
    const params = getFilterParams(
      request,
      ['academicYear', 'q', 'status', 'type', 'clinicType'],
      ['programme_id']
    )

    return saveAndRedirect(request, response, `/sessions?${params}`)
  },

  /**
   * @type {RequestHandler<Record<string, string>, Record<string, unknown>, Record<string, unknown>, PatientFilterQuery>}
   */
  readPatientSessions(request, response, next) {
    const { view } = request.params
    const { canBeOfferedCatchUps, option, q, programme_id, sort, yearGroup } =
      request.query
    const { data } = request.session
    const { account, session, team } = response.locals

    const showRegistration =
      session.hasRegistration &&
      session.isActive &&
      view === 'patients' &&
      !account.isSchoolUser

    response.locals.showRegistration = showRegistration
    response.locals.view = view

    let results = session.patientSessions

    // Query
    if (q) {
      results = results.filter(({ patient }) =>
        patient.tokenized.includes(String(q).toLowerCase())
      )
    }

    // Convert year groups query into an array of numbers
    let yearGroups
    if (yearGroup) {
      yearGroups = Array.isArray(yearGroup) ? yearGroup : [yearGroup]
      yearGroups = yearGroups.map((year) => Number(year))
    }

    // Convert programme IDs into an array of IDs
    let programme_ids
    if (programme_id) {
      programme_ids = Array.isArray(programme_id)
        ? programme_id
        : [programme_id]
    }

    // Filter by programme
    if (programme_id) {
      results = results.filter((patientSession) =>
        programme_ids.includes(patientSession.programme_id)
      )
    }

    // Filter defaults
    const filters = {
      register: request.query.register || 'none',
      status: request.query.status || 'none',
      clinicStatus: request.query.clinicStatus || 'none',
      instructionStatus: request.query.instructionStatus || 'none',
      patientConsent: request.query.patientConsent || 'none',
      patientDeferred: request.query.patientDeferred || 'none',
      patientIneligible: request.query.patientIneligible || 'none',
      patientRefused: request.query.patientRefused || 'none',
      patientTriage: request.query.patientTriage || 'none',
      patientVaccinated: request.query.patientVaccinated || 'none',
      schoolStatus:
        (account.isSchoolUser && request.query.schoolStatus) || 'none',
      vaccineCriteria: request.query.vaccineCriteria || 'none'
    }

    for (const key of Object.keys(filters)) {
      if (filters[key] !== 'none') {
        const keys = Array.isArray(filters[key]) ? filters[key] : [filters[key]]
        results = results.filter((patientSession) =>
          keys.includes(patientSession.patientProgramme[key])
        )
      }
    }

    // A PSD status only applies to children the session’s PSD settings cover
    if (filters.instructionStatus !== 'none') {
      results = results.filter(({ patientProgramme }) =>
        session.hasPsdProtocolFor(patientProgramme)
      )
    }

    // Filter by sub-status(es)
    for (const [programmeStatus, status] of Object.entries({
      [PatientStatus.Consent]: 'patientConsent',
      [PatientStatus.Deferred]: 'patientDeferred',
      [PatientStatus.Due]: 'vaccineCriteria',
      [PatientStatus.Refused]: 'patientRefused',
      [PatientStatus.Triage]: 'patientTriage',
      [PatientStatus.Vaccinated]: 'patientVaccinated'
    })) {
      if (filters.status === programmeStatus && filters[status] !== 'none') {
        let statuses = filters[status]
        statuses = Array.isArray(statuses) ? statuses : [statuses]
        results = results.filter((patientSession) =>
          statuses.includes(patientSession.patientProgramme[status])
        )
      }
    }

    // Filter by ineligible sub-status (from patient programme)
    if (
      filters.status === PatientStatus.Ineligible &&
      filters.patientIneligible !== 'none'
    ) {
      const ids =
        programme_ids || session.programmes.map((programme) => programme.id)
      results = results.filter((patientSession) =>
        ids.some(
          (id) =>
            patientSession.patient.programmes[id].ineligibilityStatus ===
            filters.patientIneligible
        )
      )
    }

    // Filter by year group
    if (yearGroup) {
      results = results.filter(({ patient }) =>
        yearGroups.includes(patient.yearGroup)
      )
    }

    // Filter patient by display option
    for (const key of [
      'hasAdjustment',
      'hasImpairment',
      'hasMissingNhsNumber',
      'isArchived'
    ]) {
      if (option?.includes(key)) {
        results = results.filter(({ patient }) => patient[key])
      }
    }

    // Remove patients that don't have any additional catch-up vaccinations they can be offered
    if (canBeOfferedCatchUps) {
      results = results.filter(
        ({ canBeOfferedCatchUps }) => canBeOfferedCatchUps
      )
    }

    // Remove patient sessions where outcome returns false
    results = results.filter((patientSession) => patientSession[view] !== false)

    // Schools: Show patients to bring to session, based on attendance option
    if (account.isSchoolUser && view === 'patients') {
      results = results.filter(({ patientProgramme, session }) =>
        session.attendance === SessionAttendance.All
          ? [PatientSchoolStatus.Due, PatientSchoolStatus.NoResponse].includes(
              patientProgramme.schoolStatus
            )
          : patientProgramme.schoolStatus === PatientSchoolStatus.Due
      )
    }

    // Schools: Show patients without a consent response
    if (account.isSchoolUser && view === 'no-response') {
      results = results.filter(
        ({ patientProgramme }) =>
          patientProgramme.schoolStatus === PatientSchoolStatus.NoResponse
      )
    }

    // Only show patients ready to vaccinate, and that a user can vaccinate
    if (view === 'record') {
      results = results.filter(
        (patientSession) =>
          patientSession.canRecordSessionOutcome &&
          getAccountVaccineMethods(account, patientSession).length > 0
      )
    }

    // Sort
    results =
      session.type === SessionType.Clinic && view === 'record'
        ? _.sortBy(results, 'clinicAppointment.startAt')
        : _.sortBy(results, 'patient.lastName')

    // Ensure MenACWY is the patient session linked to from session activity
    results = results.sort((a, b) =>
      a.programme.name.localeCompare(b.programme.name)
    )

    // Show only one patient session per patient
    results = _.uniqBy(results, 'patient.nhsn')

    // School users viewing ‘Bring to session’ can sort by date consent given
    const canSortByConsentDate = account.isSchoolUser && view === 'patients'

    if (canSortByConsentDate && sort === 'date') {
      // Most recent consent given date across selected programmes
      const ids =
        programme_ids || session.programmes.map((programme) => programme.id)

      const latestConsentGivenDate = (patientSession) =>
        patientSession.siblingPatientSessions
          .filter(({ programme_id }) => ids.includes(programme_id))
          .map(({ patientProgramme }) => patientProgramme?.consentGivenDate)
          .filter(Boolean)
          .sort((a, b) => getDateValueDifference(b, a))[0]

      // Sort is stable, so ties stay ordered by last name
      results.sort((a, b) => {
        const dateA = latestConsentGivenDate(a)
        const dateB = latestConsentGivenDate(b)

        // Children without a consent date go last
        if (!dateA) return dateB ? 1 : 0
        if (!dateB) return -1

        return getDateValueDifference(dateB, dateA)
      })
    }

    // Results
    response.locals.results = getResults(results, request.query)
    response.locals.pages = getPagination(results, request.query)

    // Programme filter options
    if (session.programmes.length > 1) {
      response.locals.programmeItems = session.programmes.map((programme) => ({
        text: programme.name,
        value: programme.id,
        checked: programme_ids?.includes(programme.id) ?? false
      }))
    }

    // Checkbox filter options (select one)
    let vaccineCriteria
    const programmeTypes = session.programmes.map((programme) => programme.type)
    if (programmeTypes.includes(ProgrammeType.Flu)) {
      vaccineCriteria = Object.values(RecordVaccineCriteria).filter(
        (criteria) =>
          ![
            RecordVaccineCriteria.NoMMRPreference,
            RecordVaccineCriteria.AlternativeMMRInjectionOnly
          ].includes(criteria)
      )
    } else if (programmeTypes.includes(ProgrammeType.MMR)) {
      vaccineCriteria = Object.values(RecordVaccineCriteria).filter(
        (criteria) =>
          [
            RecordVaccineCriteria.NoMMRPreference,
            RecordVaccineCriteria.AlternativeMMRInjectionOnly
          ].includes(criteria)
      )
    }

    const checkboxFilters = {
      record: {
        vaccineCriteria: session.canOfferAlternativeVaccine && vaccineCriteria
      }
    }

    const radioFilters = {
      patients: {
        register: showRegistration && RegistrationStatus,
        instructionStatus:
          session.psdUsage !== PsdUsage.None && InstructionStatus
      },
      instructions: {
        instructionStatus: InstructionStatus
      }
    }

    // Sort options (only when filtering by ‘Bring to session’)
    if (canSortByConsentDate) {
      response.locals.sortItems = [
        {
          text: 'Last name',
          value: 'name',
          checked: !sort || sort === 'name'
        },
        {
          text: 'Date consent given',
          value: 'date',
          checked: sort === 'date'
        }
      ]
    }

    response.locals.checkboxFilters = checkboxFilters[view]
    response.locals.radioFilters = radioFilters[view]

    // School sessions are set up for specific year groups. Clinic sessions
    // aren’t, so use all the year groups the team vaccinates at any of its
    // schools (i.e. taking SEN schools into account)
    const yearGroupOptions =
      session.type === SessionType.Clinic
        ? team.getYearGroupsForAllProgrammes(
            session.academicYear,
            team.hasSenSchools
          )
        : session.school && session.yearGroups

    if (yearGroupOptions) {
      response.locals.yearGroupItems = yearGroupOptions.map((yearGroup) => ({
        text: formatYearGroup(yearGroup),
        value: yearGroup,
        checked: yearGroups?.includes(yearGroup) || false
      }))
    }

    // Clean up session data
    delete data.option
    delete data.instructionStatus
    delete data.patientConsent
    delete data.patientDeferred
    delete data.patientIneligible
    delete data.patientRefused
    delete data.patientTriage
    delete data.patientVaccinated
    delete data.programme_id
    delete data.q
    delete data.register
    delete data.schoolStatus
    delete data.sort
    delete data.status
    delete data.vaccineCriteria
    delete data.yearGroup

    return next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  filterPatientSessions(request, response) {
    const { session_id, view } = request.params

    const params = getFilterParams(
      request,
      [
        'clinicStatus',
        'instructionStatus',
        'q',
        'register',
        'schoolStatus',
        'sort',
        'status'
      ],
      [
        'canBeOfferedCatchUps',
        'option',
        'patientConsent',
        'patientDeferred',
        'patientIneligible',
        'patientRefused',
        'patientTriage',
        'patientVaccinated',
        'programme_id',
        'vaccineCriteria',
        'yearGroup'
      ]
    )

    return saveAndRedirect(
      request,
      response,
      `/sessions/${session_id}/${view}?${params}`
    )
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  showAppointments(request, response, next) {
    const { session } = response.locals
    const allAppointments = session.appointments

    // Feed the view all of the information (incl. headers) it needs to present in the day view
    const vaccinationPeriodTables = []
    for (const vaccinationPeriod of session.vaccinationPeriods) {
      const allSlotTimes = [
        ...new Set(
          vaccinationPeriod
            .allSlotStartTimes(session.slotLength)
            .map((time) => time.getTime())
        )
      ].map((time) => new Date(time))

      const headers = [
        'Time',
        ...Array(vaccinationPeriod.vaccinatorCount)
          .keys()
          .map((index) => `Slot ${index + 1}`)
      ]

      // Track which column index is free at which row, to avoid overlap
      const columnFreeFromRow = Array(vaccinationPeriod.vaccinatorCount).fill(0)

      const rows = allSlotTimes.map((time, rowIndex) => {
        const rowValues = []
        rowValues.push({
          header: headers[0],
          timeSlot: formatTime(time, { isHour12: false })
        })

        const appointmentsStartingNow = allAppointments.filter(
          (appointment) => appointment.startAt.getTime() === time.getTime()
        )

        for (const appointment of appointmentsStartingNow) {
          // Find the first free column
          const freeColumnIndex = columnFreeFromRow.findIndex(
            (nextFreeRow) => nextFreeRow <= rowIndex
          )
          if (freeColumnIndex === -1) {
            // Overbooked! Every column is occupied by an earlier appointment
            console.log(
              `No free vaccinator column at ${time.toISOString()} — session may be overbooked`
            )
          }

          const slotSpan = appointment.slotCount
          if (freeColumnIndex >= 0) {
            columnFreeFromRow[freeColumnIndex] = rowIndex + slotSpan
          }
          rowValues.push({
            appointment,
            slotSpan
          })
        }

        // Only need "Book" cells where a column's not already covered by an appointment
        const freeSlotCount = columnFreeFromRow.filter(
          (nextFreeRow) => nextFreeRow <= rowIndex
        ).length

        rowValues.push(
          ...Array.from({ length: freeSlotCount }, () => ({
            appointment: null,
            slotSpan: 1
          }))
        )

        const params = new URLSearchParams()
        params.append('slot', time.toISOString())
        return {
          bookingQueryString: params.toString(),
          rowValues
        }
      })

      vaccinationPeriodTables.push({
        vaccinationPeriod,
        periodNumber: vaccinationPeriodTables.length + 1,
        headers,
        rows
      })
    }

    response.locals.vaccinationPeriodTables = vaccinationPeriodTables

    return next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  edit(request, response) {
    const { session_id } = request.params
    const { data } = request.session

    // Copy the saved session to the wizard context, if not already there
    let session = Session.findOne(session_id, data.wizard)
    if (!session) {
      // NB: response.locals.session was read from the global context in read()
      session = Session.create(response.locals.session, data.wizard)
    }

    // Set up the transaction metadata that controls how some clinic values are entered
    if (session.type === SessionType.Clinic) {
      const vaccinatorCounts = new Set(
        session.vaccinationPeriods.map((period) => period.vaccinatorCount)
      )
      const variableVaccinatorCounts = vaccinatorCounts.size > 1
      data.transaction = {
        hasVariableVaccinatorCounts: variableVaccinatorCounts ? 'true' : 'false'
      }
      if (!variableVaccinatorCounts) {
        data.transaction.consistentVaccinatorCount = vaccinatorCounts
          .values()
          .next()
          .value.toString()
      }
    }

    const sessionWithFullContext = new Session(session, data)
    if (session.type === SessionType.Clinic) {
      response.locals.appointmentsToCancel =
        sessionWithFullContext.appointmentsToCancel.sort((a, b) =>
          getDateValueDifference(a.startAt, b.startAt)
        )
    }

    // Give access to the data needed for the summaryRows
    response.locals.session = sessionWithFullContext

    // Show back link to session page
    response.locals.back = session.uri

    return response.render('session/edit')
  },

  /**
   * @param {string} type - Form type
   * @returns {RequestHandler<Record<string, string>>} Request handler
   */
  update(type) {
    return (request, response) => {
      const { session_id } = request.params
      const { data } = request.session
      const { __, account } = response.locals

      // Update session data
      const session = Session.update(
        session_id,
        data.wizard.sessions[String(session_id)],
        data
      )

      // Cancel any appointments that can't be honoured
      if (session.type === SessionType.Clinic) {
        const offerRebooking = true // TODO: ask the user whether to allow rebooking
        session.appointmentsToCancel.forEach((appointment) => {
          const booking = appointment.booking
          appointment = booking.findAppointment(appointment.uuid)
          appointment.cancelAppointment(account, offerRebooking)

          ClinicBooking.update(booking.uuid, booking, data)
        })
      }

      // Clean up session data
      delete data.vaccinationPeriods
      delete data.transaction
      delete data.session
      delete data.wizard

      request.flash('success', __(`session.${type}.success`, { session }))

      saveAndRedirect(request, response, session.uri)
    }
  },

  /**
   * @param {string} type - Form type
   * @returns {RequestHandler<Record<string, string>>} Request handler
   */
  readForm(type) {
    return (request, response, next) => {
      const { session_id, view } = request.params
      const { data, referrer } = request.session
      const { __, team } = response.locals

      // Force saving of the session type before we fork based on it; avoid race condition
      if (view === 'type' && request.method === 'POST') {
        request.session.save(() => {})
      }

      // Setup wizard if not already setup
      let session = Session.findOne(session_id, data.wizard)
      if (!session) {
        session = Session.create(response.locals.session, data.wizard)
      }
      response.locals.session = new Session(session, data)

      const journey = {
        [`/`]: {},
        [`/${session_id}/${type}/type`]: {
          [`/${session_id}/${type}/programmes`]: {
            data: 'session.type',
            excludedValue: SessionType.Clinic
          }
        },
        [`/${session_id}/${type}/clinic-type`]: {},
        [`/${session_id}/${type}/programmes`]: {
          [`/${session_id}/${type}/clinic`]: () => {
            if (session.type !== SessionType.Clinic) {
              return false
            }

            // If only flu was selected for a clinic, skip past the catch-ups question (enforce no catch-ups)
            const presetNames = data.session?.['presetNames']
            const selectedProgrammeCount = presetNames?.length
            if (
              selectedProgrammeCount === 1 &&
              presetNames?.includes(SessionPresetName.Flu)
            ) {
              return true
            }

            // If every programme was selected for a clinic, skip past the catch-ups question (as it's not relevant)
            const maxProgrammeCount = SessionPresets.filter(
              ({ clinicOnly }) => !clinicOnly
            ).length
            if (selectedProgrammeCount === maxProgrammeCount) {
              return true
            }

            return false
          }
        },
        ...(session.type === SessionType.School
          ? {
              [`/${session_id}/${type}/school`]: {},
              [`/${session_id}/${type}/year-groups`]: {},
              [`/${session_id}/${type}/date`]: {},
              [`/${session_id}/${type}/consent-contacts`]: {}
            }
          : {
              [`/${session_id}/${type}/catch-ups`]: {},
              [`/${session_id}/${type}/clinic`]: {},
              [`/${session_id}/${type}/date`]: {},
              [`/${session_id}/${type}/vaccination-periods`]: {},
              [`/${session_id}/${type}/vaccinators`]: {},
              [`/${session_id}/${type}/appointment-length`]: {}
            }),
        ...(session.presetNames?.includes(SessionPresetName.MMR) &&
        session.type === SessionType.School
          ? {
              [`/${session_id}/${type}/mmr-consent`]: {}
            }
          : {}),
        [`/${session_id}/${type}/check-answers`]: {},
        [`/${session_id}`]: {}
      }

      response.locals.paths = {
        ...wizard(journey, request),
        ...(type === 'edit' && {
          back: `${session.uri}/edit`,
          next: `${session.uri}/edit`
        }),
        ...(referrer && { back: referrer })
      }

      response.locals.type = type

      // Some questions are not asked during journey (you can only access them from
      // the check-answers page), so they need an explicit next path
      response.locals.paths.next =
        response.locals.paths.next || `${session.uri}/new/check-answers`

      // Set up different methods for clinic selection, based on number of clinics
      if (session.type === SessionType.Clinic) {
        const usableNumberOfRadios = 16
        if (team.clinics.length <= usableNumberOfRadios) {
          response.locals.clinicRadios = Object.values(team.clinics)
            .map((clinic) => new Clinic(clinic))
            .map((clinic) => ({
              text: clinic.name,
              value: clinic.id,
              ...(clinic.address && {
                attributes: {
                  'data-hint': clinic.formatted.address
                },
                hint: clinic.formatted.address
              })
            }))
        } else {
          response.locals.clinics = Clinic.findAll(data)
        }
      }

      if (session.type === SessionType.School) {
        const schools = School.findAll(data)

        response.locals.schools = schools

        // Only show primary schools if session is administering flu or MMR
        if (
          ![SessionPresetName.Flu, SessionPresetName.MMR].some((presetName) =>
            session.presetNames?.includes(presetName)
          )
        ) {
          response.locals.schools = schools.filter(
            (school) => school.phase === SchoolPhase.Secondary
          )
        }
      }

      if (session.school_id) {
        response.locals.yearGroupItems = [
          {
            label: __('session.yearGroups.all'),
            value: 'All',
            behaviour: 'inclusive'
          },
          {
            divider: __('divider.or')
          },
          ...getSessionYearGroups(
            session.school_id,
            session.presets,
            team,
            session.academicYear
          ).map((year) => ({
            text: formatYearGroup(year),
            value: year
          }))
        ]
      }

      next()
    }
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  showForm(request, response) {
    const { session_id, view } = request.params
    const { data } = request.session
    const { __mf } = response.locals

    if (view === 'protocols') {
      // Are there any programmes selected that don't support VGD? If so, we need to make it clear
      // which programmes will get the VGD decision.
      const session = new Session(
        Session.findOne(session_id, data.wizard),
        data
      )
      const sessionProgrammes = session.programmesThatCanBeAdministered

      const programmesByVGDStatus = Object.groupBy(
        sessionProgrammes,
        ({ supportsVGD }) => (supportsVGD ? 'supported' : 'notSupported')
      )
      if (programmesByVGDStatus['notSupported']) {
        const vgdProgrammes = programmesByVGDStatus['supported']
        if (vgdProgrammes) {
          const programmeNames = vgdProgrammes.map(({ name }) => `**${name}**`)
          response.locals.vgdRestrictionDescription = __mf(
            'session.protocols.vgdRestriction',
            {
              count: programmeNames.length,
              programmeNames: prototypeFilters.formatList(programmeNames)
            }
          )
        }
      }

      response.locals.programmesSupportingVGD =
        programmesByVGDStatus['supported']
    } else if (view === 'protocol-vgd') {
      // Are there any programmes selected that don't support VGD? If so, we need to make it clear
      // which programmes will get the VGD decision.
      const session = new Session(
        Session.findOne(session_id, data.wizard),
        data
      )
      const sessionProgrammes = session.canVaccinateForOtherProgrammes
        ? Programme.findAll(data).filter(({ isHidden }) => !isHidden)
        : session.programmes

      const programmesByVGDStatus = Object.groupBy(
        sessionProgrammes,
        ({ supportsVGD }) => (supportsVGD ? 'supported' : 'notSupported')
      )
      if (programmesByVGDStatus['notSupported']) {
        const vgdProgrammes = programmesByVGDStatus['supported']
        if (vgdProgrammes) {
          const programmeNames = vgdProgrammes.map(({ name }) => `**${name}**`)
          response.locals.vgdRestrictionDescription = __mf(
            'session.protocolVGD.restriction',
            {
              count: programmeNames.length,
              programmeNames: prototypeFilters.formatList(programmeNames)
            }
          )
        }
      }

      response.locals.programmesSupportingVGD =
        programmesByVGDStatus['supported']
    }

    return response.render(`session/form/${view}`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  updateForm(request, response) {
    const { session_id, view } = request.params
    const { data } = request.session
    const { paths, team } = response.locals

    let session = Session.findOne(session_id, data.wizard)
    if (view === 'type') {
      // Inject the relevant registration default, if not already set, or if changing session type
      if (
        session.hasRegistration === undefined ||
        session?.type !== request.body.session.type
      ) {
        request.body.session.hasRegistration =
          request.body.session.type === SessionType.School
            ? team.hasSchoolSessionRegistration
            : team.hasClinicSessionRegistration
      }
    } else if (view === 'clinic-type') {
      // Automatically turn off registration for drop-in only clinics
      request.body.session.hasRegistration =
        request.body.session.clinicType === ClinicType.DropIn
          ? false
          : team.hasClinicSessionRegistration
    } else if (view === 'year-groups') {
      if (request.body.session.yearGroups[0] === 'All') {
        request.body.session.yearGroups.shift()
      }
    } else if (view === 'protocols') {
      // To support more flexibility in the future, the VGD answer for nurses is a list of
      // programmes that needs converting into a protocol for each programme. We'll use the
      // same mechanism to convert the protocol choice for healthcare assistants, even though
      // that's not passed from the form as a list of programmes.
      const { vgdProgramme_idsForNurses, protocolForHCAs } =
        request.body.session
      delete request.body.session.vgdProgramme_idsForNurses
      delete request.body.session.protocolForHCAs

      // Convert the choice of protocol for healthcare assistants into a list of programmes
      // for which they'll vaccinate under VGD
      const sessionWithProgrammes = new Session(session, data)
      let vgdProgramme_idsForHCAs = []
      if (protocolForHCAs === VaccinationProtocol.VGD) {
        vgdProgramme_idsForHCAs =
          sessionWithProgrammes.programmesSupportingVGD.map(({ id }) => id)
      }

      // Set the programmes for which nurses and HCAs can vaccinate under VGD
      session.setVgdProgrammes(
        stringToArray(vgdProgramme_idsForNurses),
        stringToArray(vgdProgramme_idsForHCAs)
      )

      // If we've not selected PSDs for healthcare assistants, make sure the None value
      // is recorded for the session
      if (protocolForHCAs !== VaccinationProtocol.PSD) {
        request.body.session.psdUsage = PsdUsage.None
      }

      // If the session’s programmes only allow one way of using PSDs, the form doesn’t
      // ask which one, so record it for the session
      if (
        protocolForHCAs === VaccinationProtocol.PSD &&
        !request.body.session.psdUsage &&
        !sessionWithProgrammes.hasPsdUsageChoice
      ) {
        request.body.session.psdUsage =
          sessionWithProgrammes.availablePsdUsages.find(
            (psdUsage) => psdUsage !== PsdUsage.None
          )
      }

      session = Session.update(session_id, session, data.wizard)
    } else if (view === 'protocol-vgd') {
      // The VGD answers are lists of programmes, which need converting into a protocol for
      // each programme
      const { vgdProgramme_idsForNurses, vgdProgramme_idsForHCAs } =
        request.body.session
      delete request.body.session.vgdProgramme_idsForNurses
      delete request.body.session.vgdProgramme_idsForHCAs

      session.setVgdProgrammes(
        stringToArray(vgdProgramme_idsForNurses),
        stringToArray(vgdProgramme_idsForHCAs)
      )
      session = Session.update(session_id, session, data.wizard)
    }

    // Update values in the session model
    if (request.body.session) {
      session = Session.update(session_id, request.body.session, data.wizard)
    }

    if (session.type === SessionType.Clinic) {
      // Add the first vaccination period, if not already there
      if (!session.vaccinationPeriods?.length) {
        session.addVaccinationPeriod()
        session = Session.update(session_id, session, data.wizard)
      }

      // Automatically prevent catch-ups in flu-only clinics
      if (view === 'programmes') {
        if (session.isFluOnlyClinic) {
          session.canVaccinateForOtherProgrammes = false
          session = Session.update(session_id, session, data.wizard)
        }
      }

      // Copy the default venue information from the clinic location
      if (view === 'clinic') {
        session.venueInformation = Clinic.findOne(
          session.clinic_id,
          data
        )?.venueInformation
        Session.update(session_id, session, data.wizard)
      }

      // Act accordingly for each of the possible button clicks in the vaccination periods page
      if (view === 'vaccination-periods') {
        // Save the times entered, no matter what we're doing next
        for (let [period_uuid, vaccinationPeriodValues] of Object.entries(
          request.body.vaccinationPeriods
        )) {
          // Make sure the period start and end have date information as well as time
          const sessionDate_ = session.date
            ? session.date_
            : convertIsoDateToObject(today())
          const dateValues = {
            startAt_: { ...sessionDate_ },
            endAt_: { ...sessionDate_ }
          }
          vaccinationPeriodValues = _.merge(dateValues, vaccinationPeriodValues)

          const vaccinationPeriod = session.getVaccinationPeriod(period_uuid)
          vaccinationPeriod.startAt_ = vaccinationPeriodValues.startAt_
          vaccinationPeriod.endAt_ = vaccinationPeriodValues.endAt_

          Session.update(session_id, session, data.wizard)
        }

        // Add or remove vaccination periods, if requested
        const action = request.body.action
        if (action === 'add-period') {
          session.addVaccinationPeriod()
          Session.update(session_id, session, data.wizard)

          paths.next = request.originalUrl
        } else if (action.startsWith('remove-period-')) {
          // Remove a vaccination period
          const index = parseInt(action.substring('remove-period-'.length))
          const period_id = session.vaccinationPeriods[index].uuid
          session.removeVaccinationPeriod(period_id)
          Session.update(session_id, session, data.wizard)

          paths.next = request.originalUrl
        }
      } else if (view === 'vaccinators') {
        if (
          session?.vaccinationPeriods.length > 1 &&
          request.body.transaction.hasVariableVaccinatorCounts === 'false'
        ) {
          // Set the same number of vaccinators in all vaccination periods
          const vaccinatorCount = parseInt(
            request.body.transaction.consistentVaccinatorCount
          )
          for (const period of session.vaccinationPeriods) {
            period.vaccinatorCount = vaccinatorCount
          }
        } else {
          // Each vaccination period gets its own number of vaccinators
          for (const [period_uuid, vaccinationPeriodValues] of Object.entries(
            request.body.vaccinationPeriods
          )) {
            session.getVaccinationPeriod(period_uuid).vaccinatorCount =
              parseInt(vaccinationPeriodValues.vaccinatorCount)
          }
        }
        Session.update(session_id, session, data.wizard)
      }
    }

    return saveAndRedirect(request, response, paths.next)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  confirmInstructions(request, response) {
    const { session } = response.locals

    const patientSessions = session.patientSessions.filter(
      ({ patientProgramme }) => session.canBulkInstructFor(patientProgramme)
    )
    const programmes = _.uniqBy(
      patientSessions.map(({ programme }) => programme),
      'id'
    ).sort((a, b) => a.name.localeCompare(b.name))

    // If PSDs only cover the flu nasal spray, say so, as children who can only
    // have the injection won’t get one
    const getProgrammeNameForPsds = (programme) =>
      programme.type === ProgrammeType.Flu &&
      session.psdUsage === PsdUsage.NasalFluOnly
        ? `${programme.nameSentenceCase} (${VaccineMethod.Intranasal.toLowerCase()})`
        : programme.nameSentenceCase

    // Break down the number of patients ready for a PSD by each programme
    response.locals.patientsByProgramme = programmes.map((programme) => ({
      programmeName: getProgrammeNameForPsds(programme),
      count: patientSessions.filter(
        ({ programme_id }) => programme_id === programme.id
      ).length
    }))

    // And report the totals we'll need
    response.locals.totalPatients = _.uniqBy(
      patientSessions,
      'patient.nhsn'
    ).length
    response.locals.totalPsds = patientSessions.length

    return response.render(`session/give-instructions`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  giveInstructions(request, response) {
    const { data } = request.session
    const { __, account, session } = response.locals

    const patientsToInstruct = session.patientSessions.filter(
      ({ patientProgramme }) => session.canBulkInstructFor(patientProgramme)
    )

    for (const patientSession of patientsToInstruct) {
      patientSession.patientProgramme.giveInstruction({
        createdBy_uid: account.uid,
        programme_id: patientSession.programme.id,
        method: InstructionMethod.Bulk
      })

      PatientSession.update(patientSession.uuid, patientSession, data)
    }

    request.flash('success', __(`session.give-instructions.success`))

    return saveAndRedirect(request, response, `${session.uri}/instructions`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  sendReminders(request, response) {
    const { __, session } = response.locals

    request.flash('success', __(`session.reminders.success`, { session }))

    return saveAndRedirect(request, response, session.uri)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  cancelSession(request, response) {
    const { __, session } = response.locals

    request.flash('message', __('session.cancel.success', { session }))

    // TODO: there'll doubtless be other dependent records I need to delete too,
    //       or we may want to simply set a Cancelled status on the session instead
    Session.delete(session.id, request.session.data)

    return saveAndRedirect(request, response, '/sessions')
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  makeActive(request, response) {
    const { data } = request.session
    const { __, session } = response.locals

    Session.update(session.id, { date: today() }, data)

    request.flash('success', __('session.makeActive.success'))

    return saveAndRedirect(request, response, session.uri)
  },

  /**
   * Close the session, then carry on to the next handler
   *
   * @type {RequestHandler<Record<string, string>>}
   */
  close(request, response, next) {
    const { data } = request.session
    const { session } = response.locals

    Session.update(session.id, { closeAt: today() }, data)

    return next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  startCancel(request, response) {
    const { data } = request.session
    const { session } = response.locals

    data.cancellation = {}

    return saveAndRedirect(
      request,
      response,
      session.type === SessionType.Clinic && session.hasAppointments
        ? `${session.uri}/cancel/appointments`
        : `${session.uri}/cancel/confirm`
    )
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  showCancel(request, response) {
    const { view } = request.params
    const { session } = response.locals

    let back
    switch (view) {
      case 'appointments':
        back = session.uri
        break
      case 'rebooking':
        back = `${session.uri}/cancel/appointments`
        break
      case 'confirm':
        back =
          session.type === SessionType.Clinic && session.hasAppointments
            ? `${session.uri}/cancel/rebooking`
            : session.uri
        break
    }

    return response.render(`session/cancel/${view}`, { back })
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  updateCancel(request, response) {
    const { view } = request.params
    const { data } = request.session
    const { __, session } = response.locals

    let nextUrl
    switch (view) {
      case 'appointments':
        nextUrl = `${session.uri}/cancel/rebooking`
        break
      case 'rebooking':
        nextUrl = `${session.uri}/cancel/confirm`
        break
      case 'confirm':
        nextUrl = session.uri
        break
    }

    if (view === 'rebooking') {
      data.cancellation.offerRebooking = stringToBoolean(
        data.cancellation.offerRebooking
      )
    } else if (view === 'confirm') {
      request.flash('message', __('session.cancel.success', { session }))

      session.cancelledAt = today()
      Session.update(session.id, session, data)
    }

    return saveAndRedirect(request, response, nextUrl)
  }
}

/**
 * @import { RequestHandler, RequestParamHandler } from 'express'
 * @import { PatientFilterQuery } from '../../typings/index.d.ts'
 */
