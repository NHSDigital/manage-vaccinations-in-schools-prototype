import { fakerEN_GB as faker } from '@faker-js/faker'
import { addMonths, isAfter, isBefore } from 'date-fns'

import vaccinesData from '../datasets/vaccines.js'
import {
  ConsentStatus,
  ConsentVaccineCriteria,
  ProgrammeType,
  ReplyDecision,
  ReplyMethod,
  ReplyRefusal,
  VaccineCriteria,
  VaccineMethod
} from '../enums.js'
import {
  Child,
  ClinicAppointment,
  ContactRelationship,
  Patient,
  PatientSession,
  Programme,
  Session,
  Vaccination
} from '../models.js'
import {
  addDays,
  formatDate,
  getAcademicYear,
  isBetweenDates,
  today
} from '../utils/date.js'
import {
  getConsentStatusProperties,
  getReplyDecisionProperties
} from '../utils/enum-properties.js'
import {
  formatMarkdown,
  formatOther,
  formatContactRelationship,
  formatTag,
  formatWithSecondaryText,
  stringToBoolean
} from '../utils/string.js'
import {
  getScreenStatusesForConsentMethod,
  getScreenStatusesForPsd,
  getScreenVaccineCriteria
} from '../utils/triage.js'

import { BaseModel } from './base.js'

/**
 * @typedef {BaseModelOptions & object} ReplyOptions
 * @property {string} [uuid] - Reply UUID
 * @property {Child} [child] - Child
 * @property {ContactRelationship} [contact_] - Parent or guardian
 * @property {ReplyDecision} [decision] - Consent decision
 * @property {boolean} [hasConsentForAlternativeVaccine] - Consent for alternative vaccine
 * @property {boolean} [hasConfirmedRefusal] - Refusal confirmed
 * @property {boolean} [hasRequestedConsultation] - Consultation requested
 * @property {boolean} [hasEthnicityAnswers] - Answered ethnicity questions
 * @property {boolean} [hasDeclinedConsent] - Reply declines consent
 * @property {boolean} [hasGivenConsent] - Reply gives consent
 * @property {boolean} [hasRefusedConsent] - Reply refuses consent
 * @property {boolean} [isInvalidated] - Reply is invalid
 * @property {Date} [invalidatedAt] - When the reply was marked as invalid, if
 *   known
 * @property {ReplyMethod} [method] - Reply method
 * @property {object} [healthAnswers] - Answers to health questions
 * @property {object} [firstDose] - First dose
 * @property {object} [secondDose] - Second dose
 * @property {string} [triageNote] - Triage note for answered health questions
 * @property {ReplyRefusal} [refusalReason] - Refusal reason
 * @property {string} [refusalReasonOther] - Other refusal reason
 * @property {string} [refusalReasonDetails] - Refusal reason details
 * @property {boolean} [hasSelfConsent] - Reply given by child
 * @property {boolean} [canNotifyParents] - Child wants parents told of reply
 * @property {string} [clinicAppointment_uuid] - Clinic appointment, if given by booking one
 * @property {string} [note] - Note about this response
 */

/**
 * @class Reply
 */
export class Reply extends BaseModel {
  static contextKey = 'replies'
  static identifierKey = 'uuid'
  static ns = 'reply'

  /**
   * @param {ReplyOptions} options - Options
   * @param {object} [context] - Context
   */
  constructor(options, context) {
    super(options, context)

    /** @type {string|undefined} */
    this.contactRelationship_uuid

    /** @type {string|undefined} */
    this.patient_uuid

    /** @type {Patient|undefined} */
    this.patient

    /** @type {string|undefined} */
    this.programme_id

    /** @type {Programme|undefined} */
    this.programme

    /** @type {string|undefined} */
    this.session_id

    /** @type {Session|undefined} */
    this.session

    this.context = context
    this.uuid = options?.uuid || faker.string.uuid()
    this.child = options?.child && new Child(options.child)
    this.hasConsentForAlternativeVaccine =
      options?.hasConsentForAlternativeVaccine &&
      stringToBoolean(options?.hasConsentForAlternativeVaccine)
    this.hasConfirmedRefusal = stringToBoolean(options?.hasConfirmedRefusal)
    this.hasRequestedConsultation = stringToBoolean(
      options?.hasRequestedConsultation
    )
    this.decision =
      this.hasConfirmedRefusal === true
        ? ReplyDecision.Refused
        : options?.decision
    this.hasEthnicityAnswers = stringToBoolean(options?.hasEthnicityAnswers)
    this.hasDeclinedConsent = this.decision === ReplyDecision.Declined
    this.hasGivenConsent = [
      ReplyDecision.Given,
      ReplyDecision.OnlyAlternativeInjection,
      ReplyDecision.OnlyMenACWY,
      ReplyDecision.OnlyTdIPV
    ].includes(this.decision)
    this.hasRefusedConsent = [
      ReplyDecision.AlreadyVaccinated,
      ReplyDecision.Refused
    ].includes(this.decision)
    this.isInvalidated =
      this?.decision === ReplyDecision.NoResponse
        ? false // Don’t show non response as invalid
        : stringToBoolean(options?.isInvalidated) || false
    this.invalidatedAt =
      this.isInvalidated && options?.invalidatedAt
        ? new Date(options.invalidatedAt)
        : undefined
    this.method = options?.method
    this.hasSelfConsent = options?.hasSelfConsent || false
    // A child responding for themselves has no contact record to keep this
    // choice on, so it stays with their response
    this.canNotifyParents = stringToBoolean(options?.canNotifyParents)
    this.clinicAppointment_uuid = options?.clinicAppointment_uuid
    this.note = options?.note || ''

    // For reasons of simplicity, we use `contactRelationship_` this to store contact
    // details in the parental consent journey.
    // TODO: Find out why contact() setter doesn’t work for this purpose
    this.contactRelationship_ =
      options?.contactRelationship_ &&
      new ContactRelationship(options.contactRelationship_)
    this.contactRelationship_?.setResponse(this)

    // Communication needs are given with each response, rather than being
    // kept with the contact
    // A parent can’t say they have communication needs without saying what
    // they are (the service would ask them to), so ‘Yes’ without any details
    // is treated as ‘No’. If the question hasn’t been answered, it’s left
    // unset, so no answer is selected in forms
    const hasCommunicationNeeds = stringToBoolean(
      options?.hasCommunicationNeeds
    )
    const communicationNeeds = hasCommunicationNeeds
      ? options?.communicationNeeds?.trim()
      : undefined
    this.hasCommunicationNeeds =
      hasCommunicationNeeds === undefined ? undefined : !!communicationNeeds
    if (communicationNeeds) {
      this.communicationNeeds = communicationNeeds
    }

    // Given options
    if (this.hasGivenConsent) {
      this.healthAnswers = this.hasGivenConsent && options?.healthAnswers
      this.triageNote = this.hasGivenConsent && options?.triageNote
    }

    // Refusal options
    if (
      [
        ReplyDecision.Declined,
        ReplyDecision.Refused,
        ReplyDecision.OnlyMenACWY,
        ReplyDecision.OnlyTdIPV
      ].includes(this.decision)
    ) {
      this.refusalReason = options?.refusalReason || ''

      if (this.refusalReason === ReplyRefusal.Other) {
        this.refusalReasonOther = options?.refusalReasonOther
      }

      if (
        ![ReplyRefusal.Personal, ReplyRefusal.Other].includes(
          this.refusalReason
        )
      ) {
        this.refusalReasonDetails = options?.refusalReasonDetails || ''
      }
    }

    // Already vaccinated response
    if (this.isDelivered) {
      this.decision =
        options?.refusalReason === ReplyRefusal.AlreadyVaccinatedMMR
          ? ReplyDecision.AlreadyVaccinated
          : this.decision
    }

    if (
      [ReplyDecision.AlreadyVaccinated, ReplyDecision.Refused].includes(
        this.decision
      )
    ) {
      this.firstDose = options?.firstDose && new Vaccination(options.firstDose)

      if (options?.firstDose?.isScheduled) {
        this.firstDose.createdAt = addMonths(this.child?.dob, 12)
      }

      this.secondDose =
        options?.secondDose && new Vaccination(options.secondDose)

      if (options?.secondDose?.isScheduled) {
        this.secondDose.createdAt = addMonths(this.child?.dob, 40)
      }
    }
  }

  /**
   * Get respondent’s full name
   *
   * @returns {string|undefined} Full name
   */
  get fullName() {
    if (this.contactRelationship) {
      return this.contactRelationship.fullName
    } else if (this.child) {
      return this.child.fullName
    }
  }

  /**
   * Get respondent’s relationship to child
   *
   * @returns {string|undefined} Relationship to child
   */
  get relationship() {
    if (this.hasSelfConsent) {
      return `${this.child.fullFriendlyName} (${this.child.childOrYoungPerson})`
    } else if (this.contactRelationship) {
      return this.contactRelationship.relationship
    }
  }

  /**
   * Get full name and relationship to child
   *
   * @returns {string} Full name and relationship
   */
  get fullNameAndRelationship() {
    return this.hasSelfConsent
      ? this.relationship
      : formatContactRelationship(this.contactRelationship, false)
  }

  /**
   * Get parent or guardian who responded
   *
   * @returns {ContactRelationship|undefined} Contact
   */
  get contactRelationship() {
    // A clinic booking keeps its own contact details, rather than storing
    // them with the other contacts
    if (this.clinicAppointment_uuid) {
      return this.contactRelationship_
    }

    // Link the contact to this response, to show the details given in it
    return ContactRelationship.findOne(
      this.contactRelationship_uuid,
      this.context
    )?.setResponse(this)
  }

  /**
   * Update parent or guardian who responded
   *
   * @param {object} updates - Updates
   */
  set contactRelationship(updates) {
    // Without a contact to update, `ContactRelationship.update` would create a
    // blank one with an `undefined` key, which every other response without a
    // contact would then find as theirs
    if (!this.contactRelationship_uuid) {
      return
    }

    ContactRelationship.update(
      this.contactRelationship_uuid,
      updates,
      this.context
    )
  }

  /**
   * Get clinic appointment, if this response was given by booking one
   *
   * @returns {ClinicAppointment|undefined} Clinic appointment
   */
  get clinicAppointment() {
    if (this.clinicAppointment_uuid) {
      return ClinicAppointment.findOne(
        this.clinicAppointment_uuid,
        this.context
      )
    }
  }

  /**
   * Get who gave this response, so we can tell when a newer response from
   * the same person replaces it
   *
   * @returns {string|undefined} Respondent
   */
  get respondent() {
    if (this.hasSelfConsent) {
      return 'child'
    }

    // Someone who booked a clinic appointment, but isn’t one of the child’s
    // contacts, counts as a different respondent for each appointment
    if (this.clinicAppointment_uuid && !this.contactRelationship_uuid) {
      return `clinic-appointment-${this.clinicAppointment_uuid}`
    }

    return this.contactRelationship_uuid
  }

  /**
   * Was the consent response delivered?
   *
   * @returns {boolean} Response was delivered
   */
  get isDelivered() {
    // Only invites to give consent online can have delivery failures
    if (this.method !== ReplyMethod.Website) {
      return true
    }

    return !!this.contactRelationship?.hasDeliveredContact
  }

  /**
   * Get the academic year reply was submitted
   *
   * @returns {number} Academic year reply was submitted
   */
  get academicYear() {
    return getAcademicYear(this.createdAt)
  }

  /**
   * Get date response becomes valid
   *
   * @returns {Date|undefined} Date response becomes valid
   */
  get validFrom() {
    // Responses for seasonal programmes are valid from when the season starts
    if (this.programme?.isSeasonal) {
      return this.programme.getSeasonStartAt(this.academicYear)
    }
  }

  /**
   * Is consent response not yet valid?
   *
   * @returns {boolean} Consent response is not yet valid
   */
  get isNotYetValid() {
    return isBefore(today(), this.validFrom)
  }

  /**
   * Get expiry date
   *
   * @returns {Date|undefined} Expiry date, or undefined if it never expires
   */
  get expiresAt() {
    // Responses for seasonal programmes expire when the season ends
    if (this.programme?.isSeasonal) {
      return this.programme.getSeasonEndAt(this.academicYear)
    }

    // Consent given for routine programmes expires after 15 months
    if (this.hasGivenConsent) {
      const expiry = addMonths(this.createdAt, 15)
      expiry.setHours(23)
      expiry.setMinutes(59)

      return expiry
    }

    // Refusals — incl. follow-up requests and already-vaccinated — and non-responses
    // simply don't expire
    return undefined
  }

  /**
   * Has consent response expired?
   *
   * @returns {boolean} Consent response has expired
   */
  get hasExpired() {
    const expiryDate = this.expiresAt
    return expiryDate ? isAfter(today(), expiryDate) : false
  }

  /**
   * Has this response been superseded by a newer response from the same
   * respondent?
   *
   * @returns {boolean} Response has been superseded
   */
  get isSuperseded() {
    const supersededReplies = this.patientProgramme?.supersededReplies ?? []

    return supersededReplies.some(({ uuid }) => uuid === this.uuid)
  }

  /**
   * Is this a parent’s response that doesn’t count towards consent, because
   * consent isn’t sought from parents, or the child has given their own?
   *
   * @returns {boolean} Is an ignored parental response
   */
  get isIgnoredParentalReply() {
    const ignoredReplies = this.patientProgramme?.ignoredParentalReplies ?? []

    return ignoredReplies.some(({ uuid }) => uuid === this.uuid)
  }

  /**
   * Is consent response expiring soon i.e. within 30 days?
   *
   * @returns {boolean} True if consent response expires soon, false otherwise
   */
  get isExpiringSoon() {
    // Note: only an approximation here, if using hours, mins and seconds for expiry date
    const expiryDate = this.expiresAt
    return expiryDate
      ? isBetweenDates(expiryDate, today(), addDays(today(), 30))
      : false
  }

  /**
   * Is valid consent response (not invalidated, not yet valid or expired)?
   *
   * @returns {boolean} Is valid consent response
   */
  get isValid() {
    return !this.isInvalidated && !this.isNotYetValid && !this.hasExpired
  }

  /**
   * Get chosen vaccine method
   *
   * @returns {ConsentVaccineCriteria|undefined} Chosen vaccination method
   */
  get vaccineCriteria() {
    if (this.hasGivenConsent && this.programme.type === ProgrammeType.Flu) {
      switch (true) {
        case this.decision === ReplyDecision.Given &&
          !this.hasConsentForAlternativeVaccine:
          return ConsentVaccineCriteria.IntranasalOnly
        case this.decision === ReplyDecision.OnlyAlternativeInjection:
          return ConsentVaccineCriteria.AlternativeFluInjectionOnly
        default:
          return ConsentVaccineCriteria.IntranasalPreferred
      }
    }

    if (this.hasConsentForGelatineFreeVaccineOnly) {
      return ConsentVaccineCriteria.AlternativeMMRInjectionOnly
    }

    if (this.hasGivenConsent && this.programme?.type === ProgrammeType.MMR) {
      return ConsentVaccineCriteria.NoMMRPreference
    }
  }

  /**
   * Has contact given consent for the MMR vaccine that doesn’t contain
   * gelatine, and not the one that does?
   *
   * @returns {boolean} Consent given for the gelatine-free vaccine only
   */
  get hasConsentForGelatineFreeVaccineOnly() {
    if (!this.hasGivenConsent || this.programme?.type !== ProgrammeType.MMR) {
      return false
    }

    return Boolean(this.hasConsentForAlternativeVaccine)
  }

  /**
   * Has contact given consent for an injected vaccine?
   *
   * @returns {boolean} Consent given for an injected vaccine
   */
  get hasConsentForInjection() {
    return (
      this.decision === ReplyDecision.OnlyAlternativeInjection ||
      this.hasConsentForAlternativeVaccine
    )
  }

  /**
   * Get screen statuses for vaccination method(s) consented to
   *
   * @returns {Array<ScreenStatus>} Screen statuses
   */
  get screenStatusesForConsentMethod() {
    return getScreenStatusesForConsentMethod(this.programme, [this])
  }

  /**
   * Get the screen statuses that a PSD can be given with in a session, based on the
   * session’s PSD settings
   *
   * @param {Session} [session] - Session the child is being triaged for
   * @returns {Array<ScreenStatus>} Screen statuses a PSD can be given with
   */
  getPsdScreenStatusesForSession(session) {
    return getScreenStatusesForPsd(
      this.screenStatusesForConsentMethod,
      this.programme_id,
      session
    )
  }

  /**
   * Get vaccination criteria consented to use if safe to vaccinate
   *
   * @returns {ScreenVaccineCriteria|boolean} Criteria
   */
  get screenVaccineCriteria() {
    return getScreenVaccineCriteria(this.programme, [this])
  }

  /**
   * Get health questions to show based on programme and decision given
   *
   * @returns {Array} Health questions
   */
  get healthQuestionsForDecision() {
    const { Flu, HPV, MenACWY, TdIPV, MMR } = ProgrammeType
    const healthQuestionsForDecision = new Map()
    let consentedVaccine

    // Consent given for flu programme with method of vaccination
    if (this.programme?.type === Flu) {
      consentedVaccine = Object.values(vaccinesData).filter(
        (programme) => programme.type === Flu
      )

      switch (this.decision) {
        case ReplyDecision.OnlyAlternativeInjection:
          // Injection only was chosen
          consentedVaccine = consentedVaccine.filter(
            ({ method }) => method === VaccineMethod.Injection
          )
          break
        case ReplyDecision.Given: {
          // Nasal chosen, but was the alternative injection also accepted?
          if (!this.hasConsentForAlternativeVaccine) {
            consentedVaccine = consentedVaccine.filter(
              ({ method }) => method === VaccineMethod.Intranasal
            )
          }
          break
        }
        default:
          // Presumably refused consent
          consentedVaccine = []
          break
      }
    }

    // Consent given for HPV programme
    if (this.programme?.type === HPV) {
      consentedVaccine = Object.values(vaccinesData).find(
        ({ type }) => type === HPV
      )
    }

    // Consent given for MenACWY programme only
    if (this.decision === ReplyDecision.OnlyMenACWY) {
      consentedVaccine = Object.values(vaccinesData).find(
        ({ type }) => type === MenACWY
      )
    }

    // Consent given for Td/IPV programme only
    if (this.decision === ReplyDecision.OnlyTdIPV) {
      consentedVaccine = Object.values(vaccinesData).find(
        ({ type }) => type === TdIPV
      )
    }

    // Consent given for MMR programme (gelatine-free, or either vaccine)
    if (this.programme?.type == MMR) {
      const allowedCriteria = [
        VaccineCriteria.AlternativeInjection,
        ...(this.hasConsentForGelatineFreeVaccineOnly
          ? []
          : [VaccineCriteria.Injection])
      ]
      consentedVaccine = Object.values(vaccinesData)
        .filter(({ type }) => type === ProgrammeType.MMR)
        .filter(({ criteria }) => allowedCriteria.includes(criteria))
    }

    // Consent given for one programme, such as a response a team member records
    // from a patient-session’s programme page
    if (!consentedVaccine && this.programme) {
      consentedVaccine = this.programme.standardVaccine
    }

    // Consent given for all programmes in the session
    if (!consentedVaccine) {
      consentedVaccine = this.session.vaccines
    }

    /** @type {Array} */
    const consentedVaccines = Array.isArray(consentedVaccine)
      ? consentedVaccine
      : [consentedVaccine]

    for (const vaccine of consentedVaccines) {
      for (const [key, value] of Object.entries(vaccine.healthQuestions)) {
        healthQuestionsForDecision.set(key, value)
      }
    }

    return Object.fromEntries(healthQuestionsForDecision)
  }

  /**
   * Get patient programme
   *
   * @returns {PatientProgramme|undefined} Patient programme
   */
  get patientProgramme() {
    // Even if this reply is from a previous year, it can still be valid for this
    // academic year, provided it's not for a seasonal programme
    const isSeasonal = this.programme?.isSeasonal
    const replyAcademicYear = this.academicYear

    if (this.patient?.programmes) {
      return Object.values(this.patient.programmes).find(
        (patientProgramme) =>
          patientProgramme.programme_id === this.programme_id &&
          (isSeasonal
            ? patientProgramme.academicYear === replyAcademicYear
            : true)
      )
    }
  }

  /**
   * Get patient session
   *
   * @returns {PatientSession|undefined} Patient session
   */
  get patientSession() {
    if (this.session_id) {
      return PatientSession.findAll(this.context).find(
        ({ patient_uuid, programme_id, session_id }) =>
          patient_uuid === this.patient_uuid &&
          programme_id === this.programme_id &&
          session_id === this.session_id
      )
    }
  }

  /**
   * Get formatted values
   *
   * @returns {object} Formatted values
   */
  get formatted() {
    return new Proxy(
      {},
      {
        get: (_target, prop) => {
          const getDecisionStatus = () => {
            let decisionStatus = formatTag(
              getReplyDecisionProperties(this.decision)
            )
            if (!this.isDelivered) {
              decisionStatus = formatTag(
                getConsentStatusProperties(ConsentStatus.NotDelivered)
              )
            } else if (this.isInvalidated) {
              decisionStatus = formatWithSecondaryText(
                formatTag({
                  colour: 'grey',
                  html: `<s>${this.decision}</s>`
                }),
                this.clinicAppointment_uuid ? 'Cancelled' : 'Invalid',
                false
              )
            } else if (this.hasExpired) {
              decisionStatus = formatWithSecondaryText(
                formatTag({
                  colour: 'grey',
                  html: `<s>${this.decision}</s>`
                }),
                'Expired',
                false
              )
            } else if (this.isIgnoredParentalReply) {
              decisionStatus = formatWithSecondaryText(
                formatTag({
                  colour: 'grey',
                  html: `<s>${this.decision}</s>`
                }),
                this.patientProgramme?.usesParentalConsent
                  ? 'Replaced by child’s own response'
                  : 'Can self-consent',
                false
              )
            } else if (this.isSuperseded) {
              decisionStatus = formatWithSecondaryText(
                formatTag({
                  colour: 'grey',
                  html: `<s>${this.decision}</s>`
                }),
                'Replaced by a newer response',
                false
              )
            } else if (this.hasConfirmedRefusal) {
              decisionStatus = formatWithSecondaryText(
                decisionStatus,
                'Confirmed',
                false
              )
            }
            return decisionStatus
          }
          const formattedDate = (date) =>
            formatDate(date, {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
              hour12: true
            })

          switch (prop) {
            case 'createdAt':
              return formattedDate(this.createdAt)
            case 'createdBy':
              return this.createdBy?.fullName || ''
            case 'expiresAt':
              return this.expiresAt
                ? formattedDate(this.expiresAt)
                : this.decision === ReplyDecision.NoResponse
                  ? 'Non-responses do not expire'
                  : 'Consent refusals do not expire'
            case 'decisionStatus':
              return getDecisionStatus()
            case 'communicationNeeds':
              return this.patient?.isSensitive
                ? 'Sensitive'
                : this.communicationNeeds || 'None'
            case 'contactRelationship':
              return formatContactRelationship(this.contactRelationship, true)
            case 'tel':
              return (
                this.contactRelationship &&
                this.contactRelationship.formatted.tel
              )
            case 'email':
              return (
                this.contactRelationship &&
                this.contactRelationship.formatted.email
              )
            case 'programme':
              return this.programme?.nameTag
            case 'refusalReason':
              return formatOther(this.refusalReasonOther, this.refusalReason)
            case 'refusalReasonDetails':
              return formatMarkdown(this.refusalReasonDetails)
            case 'note':
              return formatMarkdown(this.note)
            case 'responseType':
              return this.clinicAppointment_uuid
                ? 'Clinic booking'
                : 'Consent response'
            default:
              return undefined
          }
        }
      }
    )
  }

  /**
   * Get URI
   *
   * @returns {string} URI
   */
  get uri() {
    return `/patients/${this.patient_uuid}/programmes/${this.programme_id}/replies/${this.uuid}`
  }

  /**
   * Get public-facing form URI
   *
   * @returns {string} Public-facing form URI
   */
  get publicUri() {
    return `${this.session.consentUrl}/${this.uuid}`
  }
}

// Related by hand (see `get contactRelationship`), so responses from clinic bookings can
// use the contact details given in the booking
Reply.foreignKeys = {
  ...Reply.foreignKeys,
  contactRelationship_uuid: () => ContactRelationship
}
Reply.relate('patient_uuid', () => Patient, 'patient')
Reply.relate('programme_id', () => Programme, 'programme')
Reply.relate('session_id', () => Session, 'session')

/**
 * @import { ScreenStatus, ScreenVaccineCriteria } from '../enums.js'
 * @import { PatientProgramme } from '../models.js'
 * @import { BaseModelOptions } from './base.js'
 */
