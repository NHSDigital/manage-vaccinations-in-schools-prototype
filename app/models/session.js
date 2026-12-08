import { fakerEN_GB as faker } from '@faker-js/faker'
import { default as filters } from '@x-govuk/govuk-prototype-filters'
import { isAfter, isSameDay } from 'date-fns'
import _ from 'lodash'

import programmesData from '../datasets/programmes.js'
import {
  ClinicAppointmentStatus,
  ClinicType,
  ConsentStatus,
  ConsentWindow,
  LocationType,
  PatientStatus,
  ProgrammeType,
  PsdUsage,
  RecordVaccineCriteria,
  ReplyDecision,
  ScreenStatus,
  SessionAttendance,
  SessionPresets,
  SessionPresetName,
  SessionStatus,
  SessionType,
  TeamDefaults,
  VaccineCriteria,
  VaccinationProtocol,
  VaccineMethod
} from '../enums.js'
import {
  Clinic,
  ClinicAppointment,
  ClinicBooking,
  ClinicVaccinationPeriod,
  Consent,
  PatientProgramme,
  PatientSession,
  Programme,
  School,
  Vaccine
} from '../models.js'
import {
  addDays,
  removeDays,
  convertIsoDateToObject,
  convertObjectToIsoDate,
  formatDate,
  formatDateRange,
  getCurrentAcademicYear,
  setMidday,
  today
} from '../utils/date.js'
import { getSessionTypeProperties } from '../utils/enum-properties.js'
import { tokenize } from '../utils/object.js'
import {
  getConsentWindow,
  getPsdUsageText,
  getSessionActivityCount,
  removeSlots
} from '../utils/session.js'
import {
  formatLink,
  formatList,
  formatMarkdown,
  formatPercentBooked,
  formatTag,
  formatWithSecondaryText,
  formatYearGroups,
  sentenceCaseProgrammeName,
  stringToArray,
  stringToBoolean
} from '../utils/string.js'

import { BaseModel } from './base.js'

/**
 * @typedef {BaseModelOptions & object} SessionOptions
 * @property {string} [id] - School ID
 * @property {SessionType} [type] - Session type
 * @property {Date} [date] - Dates
 * @property {object} [date_] - Dates (from `dateInput`s)
 * @property {number} [academicYear] - Programme year
 * @property {Array<SessionPresetName>} [presetNames] - Session preset names
 * @property {string} [presetOverrideProgramme_ids] - Programme IDs (no preset)
 * @property {boolean} [hasRegistration] - Session has registration?
 * @property {ProtocolByProgramme} [protocolNurse] - Protocol for nurses, by programme
 * @property {ProtocolByProgramme} [protocolHCA] - Protocol for HCAs, by programme
 * @property {PsdUsage} [psdUsage] - Which programmes/methods use PSDs
 *
 *   Clinics only
 * @property {ClinicType} [clinicType] - open or drop-in?
 * @property {boolean} [canVaccinateForOtherProgrammes] - allow programmes beyond those targeted to be administered?
 * @property {Array<ClinicVaccinationPeriod>} [vaccinationPeriods] - Vaccination periods
 * @property {number} [slotLength] - the default length of an appointment, in minutes; for flu-only clinics, this is the nasal spray length
 * @property {boolean} [useTwoSlotsForInjectedFlu] - should we use two slots for IM flu in a flu-only clinics?
 * @property {number} [vaccinationCountForLongAppointment] - the number of vaccinations that trigger a longer appointment (not used for flu-only clinics)
 * @property {string} [venueInformation] - Venue information e.g. entrance to use, room to find, etc.
 *
 *   Schools only
 * @property {Array<number>} [yearGroups] - Year groups
 * @property {Date} [consentOpenAt] - Date consent window opens
 * @property {object} [consentOpenAt_] - Date consent window opens (from `dateInput`)
 * @property {SessionConsentContacts} [consentContacts] - Send consent requests to refusers?
 * @property {SessionMMRConsent} [mmrConsent] - Does session use MMR outbreak comms?
 * @property {Date} [closeAt] - Date session closed
 * @property {Date} [cancelledAt] - Date session cancelled
 * @property {number} [reminderWeeks] - Weeks before session to send reminders
 * @property {object} [register] - Patient register
 * @property {SessionAttendance} [attendance] - Which patients to bring to session
 */

/**
 * The protocol to use for each programme. Hidden programmes are never included, and a
 * `null` value means there’s no protocol (e.g. HCAs can’t vaccinate unless there’s a PSD).
 *
 * @typedef {Record<string, VaccinationProtocol|null>} ProtocolByProgramme
 */

/**
 * The minimal shape of appointment data needed to work out how long an appointment will take,
 * and so which slots it could be booked into.
 *
 * @typedef {Pick<ClinicAppointment, 'selected_programme_ids' | 'fluDecision'>} AppointmentLengthFactors
 */

/**
 * The vaccination choices decided for a clinic appointment
 *
 * @typedef {AppointmentLengthFactors & {fluAlternative: (boolean|undefined), mmrAlternative: (boolean|undefined)}} ClinicVaccinationChoices
 */

/**
 * Get a protocol for every programme within the scope of Mavis (i.e. not hidden)
 *
 * @param {(programme: ProgrammeOptions) => VaccinationProtocol|null} protocolFor - Protocol for a programme
 * @returns {ProtocolByProgramme} Protocol for each programme
 */
function getProtocolsForProgrammes(protocolFor) {
  const programmes = Object.values(programmesData).filter(
    ({ isHidden }) => !isHidden
  )

  return Object.fromEntries(
    programmes.map((programme) => [programme.id, protocolFor(programme)])
  )
}

/**
 * Format programme names to start a line, e.g. ‘Flu and Td/IPV’
 *
 * @param {Array<Programme>} programmes - Programmes
 * @returns {string} Programme names, with the first letter capitalised
 */
function formatProgrammeNamesAsPrefix(programmes) {
  const programmeNames = programmes.map(({ name }) =>
    sentenceCaseProgrammeName(name)
  )
  return _.upperFirst(filters.formatList(programmeNames))
}

/**
 * @class Session
 */
export class Session extends BaseModel {
  static contextKey = 'sessions'
  static identifierKey = 'id'
  static ns = 'session'

  /**
   * @param {SessionOptions} options - Options
   * @param {object} [context] - Context
   */
  constructor(options, context) {
    super(options, context)

    /** @type {string|undefined} */
    this.clinic_id

    /** @type {Clinic|undefined} */
    this.clinic

    /** @type {string|undefined} */
    this.school_id

    /** @type {School|undefined} */
    this.school

    this.context = context
    this.id = options?.id || faker.helpers.replaceSymbols('###')
    this.type = options?.type || SessionType.School
    this.date = options?.date && new Date(options.date)
    this.date_ = options?.date_
    this.academicYear = options?.academicYear || getCurrentAcademicYear()
    this.presetNames = stringToArray(options?.presetNames)
    this.presetOverrideProgramme_ids = options?.presetOverrideProgramme_ids
    this.cancelledAt = options?.cancelledAt && new Date(options.cancelledAt)
    this.hasRegistration = stringToBoolean(options?.hasRegistration)
    this.register = options?.register || {}

    // By default, nurses use PGDs and HCAs don’t use VGDs, for every programme
    this.protocolNurse = _.isEmpty(options?.protocolNurse)
      ? getProtocolsForProgrammes(() => VaccinationProtocol.PGD)
      : options.protocolNurse
    this.protocolHCA = _.isEmpty(options?.protocolHCA)
      ? getProtocolsForProgrammes(() => null)
      : options.protocolHCA
    this.psdUsage = options?.psdUsage || PsdUsage.None

    if (this.type === SessionType.Clinic) {
      this.clinicType = options?.clinicType
      this.canVaccinateForOtherProgrammes = stringToBoolean(
        options?.canVaccinateForOtherProgrammes
      )
      this.vaccinationPeriods = options?.vaccinationPeriods
        ? options.vaccinationPeriods.map(
            (period) => new ClinicVaccinationPeriod(period)
          )
        : []
      this.slotLength = options?.slotLength
      this.useTwoSlotsForInjectedFlu = stringToBoolean(
        options?.useTwoSlotsForInjectedFlu
      )
      this.vaccinationCountForLongAppointment = Number(
        options?.vaccinationCountForLongAppointment
      )
      this.venueInformation = options?.venueInformation
    }

    if (this.type === SessionType.School) {
      this.yearGroups = stringToArray(options?.yearGroups).map(Number)
      this.consentOpenAt = options?.consentOpenAt
        ? new Date(options.consentOpenAt)
        : this.date
          ? removeDays(this.date, TeamDefaults.SessionOpenWeeks * 7)
          : undefined
      this.consentOpenAt_ = options?.consentOpenAt_
      this.closeAt = options?.closeAt && new Date(options.closeAt)
      this.reminderWeeks =
        options?.reminderWeeks || TeamDefaults.SessionReminderWeeks
      this.consentContacts = options?.consentContacts
      this.mmrConsent = this.presetNames?.includes(SessionPresetName.MMR)
        ? options?.mmrConsent
        : undefined
      this.attendance = options?.attendance || SessionAttendance.All
    }
  }

  /**
   * Get session date for `dateInput`
   *
   * @returns {object|string} `dateInput` object
   */
  get date_() {
    return convertIsoDateToObject(this.date)
  }

  /**
   * Set session date from `dateInput`s
   *
   * @param {object} object - dateInput object
   */
  set date_(object) {
    if (object) {
      this.date = convertObjectToIsoDate(object)
    }
  }

  /**
   * Get date consent window opens for `dateInput`
   *
   * @returns {object|string} `dateInput` object
   */
  get consentOpenAt_() {
    return convertIsoDateToObject(this.consentOpenAt)
  }

  /**
   * Set date consent window opens from `dateInput`
   *
   * @param {object} object - dateInput object
   */
  set consentOpenAt_(object) {
    if (object) {
      this.consentOpenAt = convertObjectToIsoDate(object)
    }
  }

  /**
   * Get date reminders to give consent are sent
   *
   * @returns {Date|undefined} Reminder dates
   */
  get reminderDate() {
    if (this.date) {
      return removeDays(this.date, 7)
    }
  }

  /**
   * Get date next automated reminder will be sent
   *
   * @returns {Date|undefined} Next reminder date
   */
  get nextReminderDate() {
    if (this.date) {
      return removeDays(this.date, this.reminderWeeks * 7)
    }
  }

  /**
   * Get consent close date
   *
   * @returns {Date|undefined} Consent close date
   */
  get consentCloseAt() {
    // Always close consent for school sessions one day before final session
    if (this.date) {
      return removeDays(this.date, 1)
    }
  }

  /**
   * Get unmatched consent responses
   *
   * @returns {Array<Consent>} Consent
   */
  get unmatchedConsents() {
    if (this.context.replies) {
      return Consent.findAll(this.context).filter(
        (consent) =>
          consent.session_id === this.id &&
          !consent.patient_uuid &&
          consent.isValid
      )
    }

    return []
  }

  /**
   * Get consent form URL
   *
   * @returns {string} Consent form URL
   */
  get consentUrl() {
    return `/give-or-refuse-consent/${this.id}`
  }

  /**
   * Get consent form HTML list
   *
   * @returns {string} Consent form HTML list
   */
  get consentForms() {
    if (!this.isCompleted) {
      let forms = [this.formatted.consentUrl]

      for (const programme of this.programmes) {
        forms = [...forms, programme.formatted.consentPdf]
      }

      return formatList(forms).replace(' nhsuk-list--bullet', '')
    }

    return ''
  }

  /**
   * Get consent window
   *
   * @returns {string} Consent window
   */
  get consentWindow() {
    return getConsentWindow(this)
  }

  /**
   * Have consent requests already been sent out?
   *
   * @returns {boolean} true if sent, false otherwise
   */
  get areConsentRequestsSent() {
    return this.consentOpenAt < today()
  }

  /**
   * Have consent reminders already been sent out?
   *
   * @returns {boolean} true if sent, false otherwise
   */
  get areConsentRemindersSent() {
    return this.nextReminderDate < today()
  }

  /**
   * Is unplanned session
   *
   * @returns {boolean} Is unplanned session
   */
  get isUnplanned() {
    return this.status === SessionStatus.Unplanned
  }

  /**
   * Is planned session
   *
   * @returns {boolean} Is planned session
   */
  get isPlanned() {
    return this.status === SessionStatus.Planned
  }

  /**
   * Is active session
   *
   * @returns {boolean} Is active session
   */
  get isActive() {
    return this.status === SessionStatus.Active
  }

  /**
   * Is completed session
   *
   * @returns {boolean} Is completed session
   */
  get isCompleted() {
    return this.status === SessionStatus.Completed
  }

  /**
   * Is closed session
   *
   * @returns {boolean} Is closed session
   */
  get isClosed() {
    return this.status === SessionStatus.Closed
  }

  /**
   * Is the session cancelled?
   *
   * @returns {boolean} True if cancelled, or false otherwise
   */
  get isCancelled() {
    return this.status === SessionStatus.Cancelled
  }

  /**
   * Does session occur in the current academic year?
   *
   * @returns {boolean} Session occurs in current academic year
   */
  get isPastSession() {
    return this.academicYear < getCurrentAcademicYear()
  }

  /**
   * Get the protocol nurses will use to give vaccinations for a programme
   *
   * @param {string} programme_id - Programme ID
   * @returns {VaccinationProtocol} Protocol (PGD, unless a VGD has been chosen)
   */
  getNurseProtocolFor(programme_id) {
    return this.protocolNurse[programme_id] || VaccinationProtocol.PGD
  }

  /**
   * Get the protocol HCAs will use to give vaccinations for a programme
   *
   * @param {string} programme_id - Programme ID
   * @returns {VaccinationProtocol|null} Protocol, or null if HCAs have no protocol for the programme
   */
  getHCAProtocolFor(programme_id) {
    return this.protocolHCA[programme_id] || null
  }

  /**
   * Get the IDs of the programmes for which nurses will give vaccinations under a VGD
   *
   * Used by the checkboxes and radios on the VGD question page. If no programmes use a VGD,
   * the exclusive ‘None’ option (an empty string) is returned, so that it shows as selected.
   *
   * @returns {Array<string>} Programme IDs
   */
  get vgdProgramme_idsForNurses() {
    return this.#vgdProgramme_idsForAnswer(this.protocolNurse)
  }

  /**
   * Get the IDs of the programmes for which HCAs can give vaccinations under a VGD
   *
   * @see vgdProgramme_idsForNurses
   * @returns {Array<string>} Programme IDs
   */
  get vgdProgramme_idsForHCAs() {
    return this.#vgdProgramme_idsForAnswer(this.protocolHCA)
  }

  /**
   * Get the protocol healthcare assistants will vaccinate under in this session
   *
   * @returns {VaccinationProtocol|string} Protocol (or the ‘None’ answer)
   */
  get protocolForHCAs() {
    if (this.psdUsage !== PsdUsage.None) {
      return VaccinationProtocol.PSD
    }

    const hcasUseVgd = this.programmesSupportingVGD.some(
      ({ id }) => this.getHCAProtocolFor(id) === VaccinationProtocol.VGD
    )
    if (hcasUseVgd) {
      return VaccinationProtocol.VGD
    }

    const noneAnswer = ''
    return noneAnswer
  }

  /**
   * @param {ProtocolByProgramme} protocolByProgramme - Stored protocols
   * @returns {Array<string>} Programme IDs (or the ‘None’ answer)
   */
  #vgdProgramme_idsForAnswer(protocolByProgramme) {
    const vgdProgramme_ids = this.programmesSupportingVGD
      .map(({ id }) => id)
      .filter(
        (programme_id) =>
          protocolByProgramme[programme_id] === VaccinationProtocol.VGD
      )

    const noneAnswer = ''
    return vgdProgramme_ids.length > 0 ? vgdProgramme_ids : [noneAnswer]
  }

  /**
   * Format the protocols a role will vaccinate under, naming the programmes each one
   * applies to when the session covers programmes under different protocols
   *
   * For example:
   * - ‘Vaccine group direction (VGD)’, if every programme is under a VGD
   * - ‘Flu: Vaccine group direction (VGD)’ and ‘Other programmes: Patient group
   *   direction (PGD)’, as a bulleted list, if only some are
   * - ‘Patient group direction (PGD)’, if no programmes are under a VGD
   *
   * @param {(programme_id: string) => VaccinationProtocol|null} protocolFor - Protocol look-up
   * @param {VaccinationProtocol|null} protocolForOtherProgrammes - Protocol for programmes
   *   not under a VGD, or null if they shouldn’t be mentioned
   * @returns {string} Formatted protocols, or an empty string if there’s nothing to show
   */
  #formatProtocols(protocolFor, protocolForOtherProgrammes) {
    const vgdProgrammes = this.programmesSupportingVGD.filter(
      ({ id }) => protocolFor(id) === VaccinationProtocol.VGD
    )
    const vgdProgramme_ids = vgdProgrammes.map(({ id }) => id)
    const otherProgrammes = this.programmesThatCanBeAdministered.filter(
      ({ id }) => !vgdProgramme_ids.includes(id)
    )

    if (vgdProgrammes.length === 0) {
      return protocolForOtherProgrammes || ''
    }

    if (otherProgrammes.length === 0) {
      return VaccinationProtocol.VGD
    }

    const protocolSummaries = [
      `${formatProgrammeNamesAsPrefix(vgdProgrammes)}: ${VaccinationProtocol.VGD}`
    ]

    if (protocolForOtherProgrammes) {
      const otherProgrammesPrefix =
        otherProgrammes.length === 1
          ? formatProgrammeNamesAsPrefix(otherProgrammes)
          : 'Other programmes'
      protocolSummaries.push(
        `${otherProgrammesPrefix}: ${protocolForOtherProgrammes}`
      )
    }

    return formatList(protocolSummaries)
  }

  /**
   * Record which programmes nurses and HCAs will give vaccinations for under a VGD
   *
   * A protocol is stored for every programme within the scope of Mavis (i.e. not hidden).
   * Programmes not given under a VGD use a PGD for nurses, and have no protocol for HCAs.
   *
   * @param {Array<string>} nurseVgdProgramme_ids - Programmes nurses give under a VGD
   * @param {Array<string>} hcaVgdProgramme_ids - Programmes HCAs give under a VGD
   */
  setVgdProgrammes(nurseVgdProgramme_ids, hcaVgdProgramme_ids) {
    this.protocolNurse = getProtocolsForProgrammes((programme) => {
      const nurseUsesVgd =
        programme.supportsVGD && nurseVgdProgramme_ids.includes(programme.id)
      return nurseUsesVgd ? VaccinationProtocol.VGD : VaccinationProtocol.PGD
    })

    this.protocolHCA = getProtocolsForProgrammes((programme) => {
      const hcaUsesVgd =
        programme.supportsVGD && hcaVgdProgramme_ids.includes(programme.id)
      return hcaUsesVgd ? VaccinationProtocol.VGD : null
    })
  }

  /**
   * Get the IDs of programmes for which HCAs can given vaccinations under PSDs
   *
   * @returns {Array<string>} - the programme IDs that PSDs can be used for
   */
  get psdProgramme_ids() {
    if (this.psdUsage === PsdUsage.None) {
      return []
    }

    if (this.psdUsage === PsdUsage.NasalFluOnly) {
      return ['flu']
    }

    if (this.canVaccinateForOtherProgrammes) {
      return Programme.findAll(this.context)
        .filter(({ isHidden }) => !isHidden)
        .map(({ id }) => id)
    }

    return this.programme_ids
  }

  /**
   * Can PSDs be used for the given patient and programme in this session?
   *
   * @param {PatientProgramme} [patientProgramme] - the vaccine type to administer
   * @returns {boolean} - True if PSDs can be used, or false otherwise
   */
  hasPsdProtocolFor(patientProgramme) {
    // Are PSDs ruled out entirely?
    if (this.psdUsage === PsdUsage.None) {
      return false
    }

    // Is the given programme not even part of this session?
    const programme_id = patientProgramme.programme_id
    if (
      !this.programme_ids.includes(programme_id) &&
      !this.canVaccinateForOtherProgrammes
    ) {
      return false
    }

    // If asking about flu and we’re restricted to the nasal spray, make sure that’s
    // an option for the child’s vaccination
    const vaccineCriteria = patientProgramme.vaccineCriteria
    const fluVaccineCriteriaForPsds = [
      RecordVaccineCriteria.IntranasalOnly,
      RecordVaccineCriteria.IntranasalPreferred
    ]
    if (
      programme_id === 'flu' &&
      this.psdUsage === PsdUsage.NasalFluOnly &&
      !fluVaccineCriteriaForPsds.includes(vaccineCriteria)
    ) {
      return false
    }

    return this.psdProgramme_ids.includes(programme_id)
  }

  /**
   * Can a PSD be added in bulk for the given child and programme in this session?
   *
   * The child must be due a vaccination they don’t yet have a PSD for, and the
   * session’s PSD settings must cover it
   *
   * @param {PatientProgramme} patientProgramme - Patient programme
   * @returns {boolean} - True if a PSD can be added, or false otherwise
   */
  canBulkInstructFor(patientProgramme) {
    return (
      patientProgramme.canBulkInstruct &&
      this.hasPsdProtocolFor(patientProgramme)
    )
  }

  /**
   * Can a PSD be used in this session for the given programme, if a child is triaged
   * with the given outcome?
   *
   * @param {string} programme_id - Programme ID
   * @param {ScreenStatus} screenStatus - Triage outcome
   * @returns {boolean} - True if PSDs can be used, or false otherwise
   */
  canUsePsdForScreenStatus(programme_id, screenStatus) {
    if (!this.psdProgramme_ids.includes(programme_id)) {
      return false
    }

    // Only the nasal spray can be given under a PSD
    if (this.psdUsage === PsdUsage.NasalFluOnly) {
      return screenStatus === ScreenStatus.VaccinateIntranasalOnly
    }

    // Any vaccine can be given under a PSD, provided it’s safe to vaccinate
    const safeToVaccinateStatuses = [
      ScreenStatus.Vaccinate,
      ScreenStatus.VaccinateAlternativeFluInjectionOnly,
      ScreenStatus.VaccinateAlternativeMMRInjectionOnly,
      ScreenStatus.VaccinateIntranasalOnly
    ]
    return safeToVaccinateStatuses.includes(screenStatus)
  }

  /**
   * Get status
   *
   * @returns {SessionStatus} Status
   */
  get status() {
    switch (true) {
      case !!this.closeAt:
        return SessionStatus.Closed
      case !!this.cancelledAt:
        return SessionStatus.Cancelled
      case !this.date:
        return SessionStatus.Unplanned
      case isSameDay(this.date, setMidday(today())):
        return SessionStatus.Active
      case isAfter(setMidday(today()), this.date):
        return SessionStatus.Completed
      default:
        return SessionStatus.Planned
    }
  }

  /**
   * Get the vaccination period with the given UUID in this clinic session
   *
   * @param {string} period_uuid - Unique ID of the vaccination period to return
   * @returns {ClinicVaccinationPeriod} Vaccination period matching given UUID
   */
  getVaccinationPeriod(period_uuid) {
    if (this.type !== SessionType.Clinic) {
      throw new Error('Session must be a clinic to get vaccination periods')
    }

    return this.vaccinationPeriods?.find(
      (period) => period.uuid === period_uuid
    )
  }

  /**
   * Add a new vaccination period to this clinic session
   *
   * @param {object} options - Any specific values to give the new period
   * @returns {ClinicVaccinationPeriod} New vaccination period
   */
  addVaccinationPeriod(options) {
    if (this.type !== SessionType.Clinic) {
      throw new Error('Session must be a clinic to add vaccination periods')
    }

    this.vaccinationPeriods = this.vaccinationPeriods || []
    this.vaccinationPeriods.push(new ClinicVaccinationPeriod(options || {}))

    const newPeriod = this.vaccinationPeriods.at(-1)
    if (this.vaccinationPeriods.length >= 2) {
      newPeriod.vaccinatorCount = this.vaccinationPeriods.at(-2).vaccinatorCount
    }

    return newPeriod
  }

  /**
   * Remove a vaccination period from this clinic session
   *
   * @param {string} period_uuid - the unique ID of the vaccination period to remove
   */
  removeVaccinationPeriod(period_uuid) {
    if (this.type !== SessionType.Clinic) {
      throw new Error('Session must be a clinic to remove vaccination periods')
    }

    const index = this.vaccinationPeriods.findIndex(
      (period) => period.uuid == period_uuid
    )
    if (index === -1) {
      throw new Error(
        `Unable to find vaccination period with uuid of ${period_uuid}`
      )
    }

    this.vaccinationPeriods.splice(index, 1)
  }

  /**
   * Is this session a flu-only clinic?
   *
   * @returns {boolean} - true if the only programme is flu, or false otherwise
   */
  get isFluOnlyClinic() {
    const programme_ids = this.programme_ids
    return programme_ids.length === 1 && programme_ids[0] === 'flu'
  }

  /**
   * Do any of the programmes we can vaccinate for in this session support a
   * vaccine group direction (VGD)?
   *
   * @returns {boolean} - true if VGD is possible, or false otherwise
   */
  get canSupportVGD() {
    return this.programmesSupportingVGD.length > 0
  }

  /**
   * Get the programmes we can vaccinate for in this session that support a vaccine group
   * direction (VGD)
   *
   * @returns {Array<Programme>} - Programmes that support VGD
   */
  get programmesSupportingVGD() {
    return this.programmesThatCanBeAdministered.filter(
      ({ supportsVGD }) => supportsVGD
    )
  }

  /**
   * Get the programmes we can vaccinate for in this session: either the session’s own
   * programmes, or every programme in Mavis if it can vaccinate for other programmes
   *
   * @returns {Array<Programme>} - Programmes in scope for this session
   */
  get programmesThatCanBeAdministered() {
    return this.canVaccinateForOtherProgrammes
      ? Programme.findAll(this.context).filter(({ isHidden }) => !isHidden)
      : this.programmes
  }

  /**
   * Get the PSD usage settings that make sense for this session’s programmes
   *
   * Using PSDs for the flu nasal spray only is only possible if the session can
   * vaccinate for flu
   *
   * @returns {Array<PsdUsage>} PSD usage settings
   */
  get availablePsdUsages() {
    const canVaccinateAgainstFlu = this.programmesThatCanBeAdministered.some(
      ({ id }) => id === 'flu'
    )

    return [
      PsdUsage.None,
      canVaccinateAgainstFlu ? PsdUsage.NasalFluOnly : null,
      PsdUsage.All
    ].filter(Boolean)
  }

  /**
   * Is there more than one way HCAs could use PSDs in this session?
   *
   * @returns {boolean} More than one PSD option is available
   */
  get hasPsdUsageChoice() {
    const psdUsagesOtherThanNone = this.availablePsdUsages.filter(
      (psdUsage) => psdUsage !== PsdUsage.None
    )
    return psdUsagesOtherThanNone.length > 1
  }

  /**
   * Can this session's targeted programmes result in conditions for longer appointments?
   *
   * @returns {boolean} - true if we can differentiate short and long appointments, or false otherwise
   */
  get canBeSetUpForLongerAppointments() {
    // No such thing as appointments in drop-in clinics
    if (this.clinicType === ClinicType.DropIn) {
      return false
    }

    // Appointments in flu-only clinics can be nasal or IM (short or long)
    if (this.isFluOnlyClinic) {
      return true
    }

    // Where appointments could be multiple injections, appointments could be short or long
    if (this.programme_ids.length > 1 || this.canVaccinateForOtherProgrammes) {
      return true
    }

    return false
  }

  /**
   * Is the session set up to use double-length appointments for some vaccination choices?
   *
   * @returns {boolean} - true if we can have long appointments, or false otherwise
   */
  get isSetUpForLongerAppointments() {
    if (this.isFluOnlyClinic) {
      return this.useTwoSlotsForInjectedFlu
    }

    return this.vaccinationCountForLongAppointment > 1
  }

  /**
   * Get the maximum number of injections that can be booked in this session
   *
   * @returns {number} - the maximum number of injections possible
   */
  get maximumNumberOfBookableInjections() {
    if (this.isFluOnlyClinic) {
      // Shouldn't really need this getter if flu only, but at least this isn't a lie
      return 1
    }

    const injectableProgrammes = Programme.findAll(this.context).filter(
      (programme) =>
        !programme.isHidden &&
        programme.vaccines.some(
          (vaccine) => vaccine.method === VaccineMethod.Injection
        )
    )

    if (this.canVaccinateForOtherProgrammes) {
      return injectableProgrammes.length
    }

    return injectableProgrammes.filter(({ id }) =>
      this.programme_ids.includes(id)
    ).length
  }

  /**
   * Calculate the default number of slots covered by the given appointment
   *
   * @param {AppointmentLengthFactors} vaccinationChoices - the appointment's vaccination info
   * @returns {number} - the default number of slots consumed by the appointment
   */
  calculateSlotCount(vaccinationChoices) {
    const isFluNasal =
      vaccinationChoices.fluDecision !== ReplyDecision.OnlyAlternativeInjection

    // Flu-only sessions will be either a nasal or IM length, the former defining the slot length
    // and will not have any other catch-up vaccinations
    if (this.isFluOnlyClinic) {
      return !isFluNasal && this.useTwoSlotsForInjectedFlu ? 2 : 1
    }

    // For all other clinics setups, count only the injections to know how long we need to allocate.
    // In this case, we expressly don't count a nasal flu vaccination, as teams can usually squeeze
    // it in.
    let injectionCount = 0
    const programme_ids = vaccinationChoices.selected_programme_ids
    if (programme_ids.includes('flu') && !isFluNasal) {
      injectionCount++
    }
    injectionCount += programme_ids.filter((id) => id !== 'flu').length

    return injectionCount >= this.vaccinationCountForLongAppointment ? 2 : 1
  }

  /**
   * How many appointments in total are possible in this clinic session?
   *
   * The returned value assumes that not of the appointments is an extended
   * appointment, so we're really returning the session's maximum possible
   * appointment count.
   *
   * @returns {number} Total number of appointment slots in this clinic session
   */
  get totalSlotCount() {
    return this.allSlotStartTimes.length
  }

  /**
   * How many appointment slots remain unbooked in this clinic session?
   *
   * @returns {number} Number of appointment slots remaining in this clinic session
   */
  get availableSlotCount() {
    return this.availableSlotStartTimes.length
  }

  /**
   * Get the number of days contacts have left to book their child into this clinic
   *
   * @returns {number} Number of days before appointment booking closes
   */
  get daysLeftToBook() {
    if (this.status !== SessionStatus.Planned) {
      return 0
    }

    // TODO: encode this assumption of closing booking 24 hours before the clinic into the booking process
    const cutOffValue = addDays(this.date, -1).valueOf()
    const todayValue = today().valueOf()

    const millisecondsPerDay = 1000 * 60 * 60 * 24
    const daysLeftToBook = (cutOffValue - todayValue) / millisecondsPerDay

    return Math.max(0, Math.floor(daysLeftToBook))
  }

  /**
   * Does the clinic have staffing levels that vary across the session?
   *
   * @returns {boolean} Staffing levels vary (`true`), or otherwise (`false`)
   */
  get hasVariableVaccinatorCounts() {
    if (this.type !== SessionType.Clinic) {
      return false
    }

    const vaccinatorCounts = new Set(
      this.vaccinationPeriods.map((period) => period.vaccinatorCount)
    )
    return vaccinatorCounts.size > 1
  }

  /**
   * Get the maximum number of vaccinators working in this clinic
   *
   * @returns {number} Maximum number of nurses vaccinating at any point in this clinic
   */
  get maximumVaccinatorCount() {
    if (this.type !== SessionType.Clinic) {
      return 0
    }

    const vaccinatorCounts = new Set(
      this.vaccinationPeriods.map((period) => period.vaccinatorCount)
    )
    return Math.max(...vaccinatorCounts)
  }

  /**
   * Get a list of all available appointment slot times, including parallel appointments
   *
   * @returns {Array<Date>} List of appointment times available to book
   */
  get availableSlotStartTimes() {
    return removeSlots(this.allSlotStartTimes, this.bookedSlotStartTimes)
  }

  /**
   * Get a list of all appointment slot times, booked or otherwise, including parallel appointments
   *
   * @returns {Array<Date>} Start times of all possible appointments in this clinic
   */
  get allSlotStartTimes() {
    const sortedPeriods = _.sortBy(this.vaccinationPeriods, 'startAt')
    return sortedPeriods
      .map((period) => period.allSlotStartTimes(this.slotLength))
      .flat()
  }

  /**
   * Get a list of all booked appointment time slots, including parallel appointments
   *
   * @returns {Array<Date>} List of appointment times booked so far
   */
  get bookedSlotStartTimes() {
    const appointments = this.appointments
    return appointments.flatMap((appointment) =>
      appointment.coveredSlotStartTimes(this.slotLength).toArray()
    )
  }

  /**
   * For a clinic session, get the percentage of slots already booked
   *
   * @returns {number} (Rounded) percentage of slots booked
   */
  get percentBooked() {
    if (this.type !== SessionType.Clinic) {
      throw new Error(
        'Booking percentages are only relevant to clinic sessions'
      )
    }

    if (!this.allSlotStartTimes.length) {
      return 100
    }

    return Math.round(
      (this.bookedSlotStartTimes.length / this.allSlotStartTimes.length) * 100
    )
  }

  /**
   * Does the clinic have any active (non-archived, non-cancelled) appointments booked?
   *
   * @returns {boolean} Active appointments (`true`), or otherwise (`false`)
   */
  get hasAppointments() {
    if (this.type !== SessionType.Clinic) {
      return false
    }

    // Same logic as in this.appointments but quicker to return
    return ClinicBooking.findAll(this.context)
      ?.flatMap(({ appointments }) => appointments)
      .some(
        (appointment) =>
          appointment.session_id === this.id &&
          appointment.status === ClinicAppointmentStatus.Booked
      )
  }

  /**
   * Get all appointments for this clinic
   *
   * @returns {Array<ClinicAppointment>} Appointments made for this session
   */
  get appointments() {
    // Same logic as in this.hasAppointments but gets the full list
    const appointments = ClinicBooking.findAll(this.context)
      ?.flatMap(({ appointments }) => appointments)
      .filter(
        (appointment) =>
          appointment.session_id === this.id &&
          appointment.status === ClinicAppointmentStatus.Booked
      )

    return appointments
  }

  /**
   * Get the clinic appointments that will involve vaccination to the given programme
   *
   * @param {string} programme_id - ID of programme whose appointments we’re interested in
   * @returns {Array<ClinicAppointment>} Clinic appointments that include vaccination for the given programme
   */
  programmeAppointments(programme_id) {
    return this.appointments.filter((appointment) =>
      appointment.selected_programme_ids.includes(programme_id)
    )
  }

  /**
   * Get all appointments for this clinic with unmatched child details
   *
   * @returns {Array<ClinicAppointment>} Appointments made for unmatched children
   */
  get unmatchedAppointments() {
    const appointments = this.appointments
    return appointments.filter(({ patient_uuid }) => !patient_uuid)
  }

  /**
   * Get a list of the appointments already made but for which we don't have capacity
   *
   * @returns {Array<ClinicAppointment>} - the appointments we'll need to cancel
   */
  get appointmentsToCancel() {
    const allAppointmentsByTime = _.groupBy(this.appointments, (appointment) =>
      appointment.startAt.getTime()
    )

    const appointmentsWithoutVaccinators = []
    Object.entries(allAppointmentsByTime).forEach(([key, appointments]) => {
      const startAt = new Date()
      startAt.setTime(Number(key))
      const vaccinationPeriod = this.vaccinationPeriods.find((period) =>
        period.includesSlotStartTime(startAt, this.slotLength)
      )
      if (!vaccinationPeriod) {
        // No longer part of a vaccination period, so cancel all appointments at this time
        appointmentsWithoutVaccinators.push(...appointments)
      } else if (vaccinationPeriod.vaccinatorCount < appointments.length) {
        // Not enough vaccinators at this time, so those who booked first get to keep their appointments
        appointments = _.sortBy(appointments, 'booking.createdAt')
        appointmentsWithoutVaccinators.push(
          ...appointments.slice(vaccinationPeriod.vaccinatorCount)
        )
      }
    })

    return appointmentsWithoutVaccinators
  }

  /**
   * Get patient sessions
   *
   * @returns {Array<PatientSession>} Patient sessions
   */
  get patientSessions() {
    if (this.context?.patients && this.id) {
      return PatientSession.findAll(this.context)
        .filter(({ session }) => session.id === this.id)
        .filter(({ patient }) => !patient?.pendingChanges?.school_id)
    }

    return []
  }

  /**
   * Get patients
   *
   * @returns {Array<PatientSession>} Patient sessions
   */
  get patients() {
    return _.uniqBy(this.patientSessions, 'patient.nhsn')
  }

  /**
   * Get session presets
   *
   * @returns {Array<SessionPreset>} Patient sessions
   */
  get presets() {
    return SessionPresets.filter((sessionPreset) =>
      this.presetNames?.includes(sessionPreset.name)
    )
  }

  /**
   * Get primary programme ids
   *
   * @returns {Array<string>} Programme IDs
   */
  get programme_ids() {
    const programme_ids = new Set()

    if (this.presetOverrideProgramme_ids) {
      for (const programme_id of this.presetOverrideProgramme_ids) {
        programme_ids.add(programme_id)
      }
    } else {
      for (const preset of this.presets) {
        for (const programmeType of preset.programmeTypes) {
          const programme = programmesData[programmeType]
          programme_ids.add(programme.id)
        }
      }
    }

    return [...programme_ids]
  }

  /**
   * Get the programmes targeted by this session
   *
   * @returns {Array<Programme>} Programmes
   */
  get programmes() {
    return this.programme_ids
      .map((id) => Programme.findOne(id, this.context))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  /**
   * Get the programmes with clinic appointments booked for them
   *
   * @returns {Array<Programme>} Programmes
   */
  get bookedProgrammes() {
    return [
      ...new Set(
        this.appointments.flatMap(
          (appointment) => appointment.selected_programme_ids
        )
      )
    ].map((id) => Programme.findOne(id, this.context))
  }

  /**
   * Get session vaccines
   *
   * @returns {Array<Vaccine>} Vaccines
   */
  get vaccines() {
    if (this.context?.vaccines && this.programmes) {
      const snomedCodes = new Set()

      for (const programme of this.programmes) {
        for (const vaccine_snomed of programme.vaccine_snomeds) {
          snomedCodes.add(vaccine_snomed)
        }
      }

      return [...snomedCodes].map(
        (snomed) => new Vaccine(this.context?.vaccines[snomed])
      )
    }

    return []
  }

  /**
   * Get all vaccine criteria used in session (if more than one)
   *
   * @returns {Array<RecordVaccineCriteria>|undefined} Vaccine criteria
   */
  get vaccineCriteria() {
    const programmeTypes = this.programmes.map((programme) => programme.type)
    const vaccineCriteria = []

    if (programmeTypes.includes(ProgrammeType.Flu)) {
      return [
        ...vaccineCriteria,
        RecordVaccineCriteria.AlternativeFluInjectionOnly,
        RecordVaccineCriteria.IntranasalOnly,
        RecordVaccineCriteria.IntranasalPreferred
      ]
    }

    if (programmeTypes.includes(ProgrammeType.MMR)) {
      return [
        ...vaccineCriteria,
        RecordVaccineCriteria.AlternativeMMRInjectionOnly
      ]
    }
  }

  /**
   * Check if session offers an alternative vaccine
   * For example, the flu programme offer both nasal and injection vaccines
   *
   * @returns {boolean} Has alternative vaccines
   */
  get canOfferAlternativeVaccine() {
    const programmesWithAlternativeVaccine = this.programmes.filter(
      ({ alternativeVaccine }) => alternativeVaccine
    )

    return programmesWithAlternativeVaccine.length > 0
  }

  /**
   * Get programme name(s)
   *
   * @returns {object} Programme name(s)
   * @example Flu
   * @example Td/IPV and MenACWY
   */
  get programmeNames() {
    return {
      sentenceCase: filters.formatList(
        this.programmes.map(({ name }) => sentenceCaseProgrammeName(name))
      ),
      titleCase: filters.formatList(this.programmes.map(({ name }) => name))
    }
  }

  /**
   * Get primary vaccination name(s)
   *
   * @returns {object} Vaccination name(s)
   * @example Flu vaccination
   * @example Td/IPV and MenACWY vaccinations
   */
  get vaccinationNames() {
    const pluralisation =
      this.programmes.length === 1 ? 'vaccination' : 'vaccinations'

    return {
      sentenceCase: `${filters.formatList(
        this.programmes.map((programme) =>
          sentenceCaseProgrammeName(programme.emailName())
        )
      )} ${pluralisation}`,
      titleCase: `${filters.formatList(this.programmes.map((programme) => programme.emailName()))} ${pluralisation}`
    }
  }

  /**
   * Get vaccination name to use in subject for email invitation
   *
   * @returns {string} Vaccination name(s)
   * @example ‘MMR catch-up’ or ‘MMR (measles, mumps and rubella) catch-up’
   */
  get vaccinationInviteNames() {
    if (this.programmes[0].type === ProgrammeType.MMR) {
      return this.programmes[0].emailName('invite')
    }
    return this.vaccinationNames.titleCase
  }

  /**
   * Get short name (programmes, type and location)
   *
   * @returns {string|undefined} Short name
   */
  get shortName() {
    if (this.type === SessionType.Clinic) {
      return this.clinicType === ClinicType.DropIn
        ? `${this.programmeNames.titleCase} drop-in clinic at ${this.location.name}`
        : `${this.programmeNames.titleCase} clinic at ${this.location.name}`
    }

    if (this.type === SessionType.Home) {
      return `${this.programmeNames.titleCase} home visit`
    }

    if (this.type === SessionType.School) {
      return `${this.programmeNames.titleCase} session at ${this.location.name}`
    }
  }

  /**
   * Get name (programmes, type, location and date)
   *
   * @returns {string} Name
   */
  get name() {
    return `${this.shortName} on ${this.formatted.dateShort}`
  }

  /**
   * Get address
   *
   * @returns {object|undefined} Address
   */
  get address() {
    const type = this.type === SessionType.School ? 'school' : 'clinic'

    if (this[type]) {
      return this[type].address
    }
  }

  /**
   * Get location (name and address)
   *
   * @returns {object} Location
   */
  get location() {
    if (this.type === SessionType.Home) {
      return {
        name: 'The child’s home'
      }
    }

    const type = this.type === SessionType.School ? 'school' : 'clinic'

    return this[type]?.location
  }

  /**
   * Get location type
   *
   * @returns {LocationType} Location type
   */
  get locationType() {
    if (this.type === SessionType.Clinic) {
      return LocationType.Clinic
    } else if (this.type === SessionType.Home) {
      return LocationType.Home
    }

    return LocationType.School
  }

  /**
   * Get session activity counts
   *
   * @returns {object} Session activity counts
   */
  get activity() {
    return new Proxy(
      {},
      {
        get: (_target, property) => {
          switch (property) {
            case 'getConsent':
              return getSessionActivityCount(this, [
                {
                  consent: ConsentStatus.NoResponse
                }
              ])
            case 'giveInstructions': {
              // Only count children the session’s PSD settings cover
              const patientSessionsNeedingInstruction =
                this.patientSessions.filter(({ patientProgramme }) =>
                  this.canBulkInstructFor(patientProgramme)
                )
              return _.uniqBy(patientSessionsNeedingInstruction, 'patient.nhsn')
                .length
            }
            default:
              return undefined
          }
        }
      }
    )
  }

  /**
   * Get session tally programme count
   *
   * @param {string} programme_id - Programme ID
   * @param {PatientStatus} status - Programme status
   * @param {VaccineCriteria} vaccineCriteria - Vaccine criteria
   * @returns {number} Session tally count
   */
  tally(programme_id, status, vaccineCriteria) {
    return getSessionActivityCount(this, [
      { programme_id, status, vaccineCriteria }
    ])
  }

  /**
   * Get how many vaccinator slots are free at each available start time
   *
   * @param {string} [ignoredAppointment_uuid] - an appointment whose slots should count as free, e.g. while it's being moved
   * @returns {Map<number, number>} Map of start time (in milliseconds) to free slot count
   */
  #freeSlotCountsByStartTime(ignoredAppointment_uuid) {
    const bookedSlotStartTimes = this.appointments
      .filter(({ uuid }) => uuid !== ignoredAppointment_uuid)
      .flatMap((appointment) =>
        appointment.coveredSlotStartTimes(this.slotLength).toArray()
      )
    const availableSlotStartTimes = removeSlots(
      this.allSlotStartTimes,
      bookedSlotStartTimes
    )

    const freeSlotCounts = new Map()
    for (const startTime of availableSlotStartTimes) {
      const key = startTime.getTime()
      freeSlotCounts.set(key, (freeSlotCounts.get(key) || 0) + 1)
    }
    return freeSlotCounts
  }

  /**
   * Get the distinct, sorted slot start times for a vaccination period
   *
   * @param {ClinicVaccinationPeriod} vaccinationPeriod - the vaccination period
   * @returns {Array<number>} Sorted, distinct slot start times, in milliseconds
   */
  #slotStartTimesForPeriod(vaccinationPeriod) {
    return [
      ...new Set(
        vaccinationPeriod
          .allSlotStartTimes(this.slotLength)
          .map((time) => time.getTime())
      )
    ].sort((a, b) => a - b)
  }

  /**
   * Get the start times from which the given number of consecutive slots could be booked,
   * taking into account existing bookings
   *
   * @param {number} requiredSlotCount - the number of consecutive slots that must be available
   * @param {string} [ignoredAppointment_uuid] - an appointment whose slots should count as free, e.g. while it's being moved
   * @returns {Array<Date>} - Start times with enough free capacity
   */
  #bookableStartTimesForSlotCount(requiredSlotCount, ignoredAppointment_uuid) {
    const freeSlotCounts = this.#freeSlotCountsByStartTime(
      ignoredAppointment_uuid
    )

    const bookableStartTimes = []

    const sortedPeriods = _.sortBy(this.vaccinationPeriods, 'startAt')
    sortedPeriods.forEach((vaccinationPeriod) => {
      const slotStartTimes = this.#slotStartTimesForPeriod(vaccinationPeriod)

      for (
        let startIndex = 0;
        startIndex <= slotStartTimes.length - requiredSlotCount;
        startIndex++
      ) {
        const coveredIndexes = _.range(
          startIndex,
          startIndex + requiredSlotCount
        )

        const hasCapacity = coveredIndexes.every(
          (index) => (freeSlotCounts.get(slotStartTimes[index]) || 0) > 0
        )

        if (hasCapacity) {
          bookableStartTimes.push(new Date(slotStartTimes[startIndex]))
        }
      }
    })

    return bookableStartTimes
  }

  /**
   * Get the start times at which the given appointment could be booked, taking into account
   * existing bookings
   *
   * This function takes only vaccination choices into account, not extension or shortening
   *
   * @param {AppointmentLengthFactors} vaccinationChoices - the appointment's vaccination info
   * @param {boolean} extendForSupportNeeds - should we add a slot to account for support needs?
   * @param {string} [ignoredAppointment_uuid] - an appointment whose slots should count as free, e.g. while it's being moved
   * @returns {Array<Date>} Start times with enough free capacity for the vaccinations
   */
  bookableStartTimesForVaccinationChoices(
    vaccinationChoices,
    extendForSupportNeeds = false,
    ignoredAppointment_uuid = undefined
  ) {
    if (this.type !== SessionType.Clinic) {
      throw new Error('Session must be a clinic to have booking slots')
    }

    const slotsForAppointment =
      this.calculateSlotCount(vaccinationChoices) +
      (extendForSupportNeeds ? 1 : 0)
    return this.#bookableStartTimesForSlotCount(
      slotsForAppointment,
      ignoredAppointment_uuid
    )
  }

  /**
   * Get the start times at which the given appointment could be booked, taking into account
   * existing bookings
   *
   * This function takes into account any shortening or extending of the appointment by the team, and ignores any
   * existing booking of the appointment itself (so an appointment being edited can keep, or overlap, its own slots)
   *
   * @param {ClinicAppointment} appointment - the appointment being booked (possibly with edited length)
   * @returns {Array<Date>} Start times with enough free capacity for the appointment
   */
  bookableStartTimesForAppointment(appointment) {
    if (this.type !== SessionType.Clinic) {
      throw new Error('Session must be a clinic to have booking slots')
    }

    const slotsForAppointment = appointment.slotCount
    return this.#bookableStartTimesForSlotCount(
      slotsForAppointment,
      appointment.uuid
    )
  }

  /**
   * Is there enough free capacity for an appointment of the given length, either at a given start time or anywhere
   * in this clinic session?
   *
   * @param {number} slotCount - the length of the appointment, in slots
   * @param {Date} [startTime] - the start time for the appointment, if it matters
   * @param {string} [ignoredAppointment_uuid] - an appointment whose slots should count as free, e.g. while it's being moved
   * @returns {boolean} - true if the appointment will fit, or false otherwise
   */
  canFitSlotCount(
    slotCount,
    startTime = undefined,
    ignoredAppointment_uuid = undefined
  ) {
    if (this.type !== SessionType.Clinic) {
      throw new Error('Session must be a clinic to have booking slots')
    }

    const bookableStartTimes = this.#bookableStartTimesForSlotCount(
      slotCount,
      ignoredAppointment_uuid
    )

    return startTime
      ? bookableStartTimes.some(
          (time) => time.getTime() === startTime.getTime()
        )
      : bookableStartTimes.length > 0
  }

  /**
   * Get the length of the longest possible appointment — either overall or for a given start time — in slots
   *
   * @param {Date|undefined} startTime - the start time for the appointment, if known
   * @param {string} [ignoredAppointment_uuid] - an appointment whose slots should count as free, e.g. while it's being moved
   * @returns {number} - the number of slots covered by the longest available appointment
   */
  longestAvailableAppointment(
    startTime = undefined,
    ignoredAppointment_uuid = undefined
  ) {
    if (this.type !== SessionType.Clinic) {
      throw new Error('Session must be a clinic to have booking slots')
    }

    const freeSlotCounts = this.#freeSlotCountsByStartTime(
      ignoredAppointment_uuid
    )
    const isSlotFree = (time) => (freeSlotCounts.get(time) || 0) > 0

    let longestSlotCount = 0
    for (const vaccinationPeriod of this.vaccinationPeriods) {
      const slotStartTimes = this.#slotStartTimesForPeriod(vaccinationPeriod)

      if (startTime) {
        const startIndex = slotStartTimes.indexOf(startTime.getTime())
        if (startIndex === -1) {
          continue
        }

        let slotCount = 0
        while (isSlotFree(slotStartTimes[startIndex + slotCount])) {
          slotCount++
        }

        return slotCount
      }

      let currentRun = 0
      for (const time of slotStartTimes) {
        currentRun = isSlotFree(time) ? currentRun + 1 : 0
        longestSlotCount = Math.max(longestSlotCount, currentRun)
      }
    }

    return longestSlotCount
  }

  /**
   * Can this clinic serve a given set of vaccination choices?
   *
   * @param {ClinicVaccinationChoices} vaccinationChoices - The vaccination choices for an appointment
   * @returns {boolean} True if this session can serve the given vaccination choices, false otherwise
   */
  canCoverVaccinationChoices(vaccinationChoices) {
    const selected_programme_ids = vaccinationChoices.selected_programme_ids

    // FUTURE: also consider IM vs. nasal for specific flu clinics, or lack of gelatine content for
    // specific communities

    return this.canVaccinateForOtherProgrammes
      ? selected_programme_ids.some((id) => this.programme_ids.includes(id))
      : selected_programme_ids.every((id) => this.programme_ids.includes(id))
  }

  /**
   * Get tokenised values (to use in search queries)
   *
   * @returns {string} Tokens
   */
  get tokenized() {
    const tokens = tokenize(this, ['location.postalCode', 'location.name'])

    return [tokens].join(' ')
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
          // Shared configuration
          const consentDateStyle = {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
          }

          // Lazily format consent window values
          const getConsentWindowData = () => {
            let consentWindow = ''
            let consentWindowSentence = ''

            switch (this.consentWindow) {
              case ConsentWindow.Opening:
                consentWindow = `Opens ${formatDate(this.consentOpenAt, consentDateStyle)}`
                consentWindowSentence = `Consent window opens on ${formatDate(this.consentOpenAt, consentDateStyle)}.`
                break
              case ConsentWindow.Closed:
                consentWindow = `Closed ${formatDate(this.consentCloseAt, consentDateStyle)}`
                consentWindowSentence = `Consent window closed on ${formatDate(this.consentCloseAt, consentDateStyle)}.`
                break
              case ConsentWindow.Open:
                consentWindow = `Open from ${formatDateRange(this.consentOpenAt, this.consentCloseAt, consentDateStyle)}`
                consentWindowSentence = `Consent window is open from ${formatDateRange(this.consentOpenAt, this.consentCloseAt, consentDateStyle)}.`
                break
            }
            return { consentWindow, consentWindowSentence }
          }

          // Lazily harvest values from each vaccination period
          const getVaccinationPeriodData = () => {
            let startAndEndTimes = ''
            let vaccinatorCounts = ''

            if (this.type === SessionType.Clinic) {
              let lastVaccinatorCount = -1
              let hasVariableVaccinatorCounts = false

              this.vaccinationPeriods.forEach(
                (vaccinationPeriod, periodIndex) => {
                  const thisPeriod =
                    vaccinationPeriod.formatted.startAndEndTimes
                  const thisVaccinatorCount =
                    vaccinationPeriod.vaccinatorCount || 0

                  startAndEndTimes += thisPeriod
                  vaccinatorCounts += `${thisVaccinatorCount} from ${thisPeriod}`
                  if (periodIndex < this.vaccinationPeriods.length - 1) {
                    startAndEndTimes += '<br>'
                    vaccinatorCounts += '<br>'
                  }

                  hasVariableVaccinatorCounts =
                    hasVariableVaccinatorCounts ||
                    (lastVaccinatorCount !== -1 &&
                      lastVaccinatorCount !== thisVaccinatorCount)
                  lastVaccinatorCount = thisVaccinatorCount
                }
              )

              if (!hasVariableVaccinatorCounts) {
                vaccinatorCounts = lastVaccinatorCount.toString()
              }
            }

            return {
              startAndEndTimes,
              vaccinatorCounts
            }
          }

          switch (prop) {
            case 'sessionType':
              return formatWithSecondaryText(
                formatTag(getSessionTypeProperties(this.type)),
                this.clinicType || '',
                false
              )

            case 'address':
              return (
                this.address &&
                Object.values(this.address).filter(Boolean).join('<br>')
              )
            case 'dateShort':
              return formatDate(this.date, { dateStyle: 'long' })
            case 'date':
              return formatDate(this.date, { dateStyle: 'full' }).replace(
                ',',
                ''
              )
            case 'nextDate':
              return formatDate(this.date, {
                weekday: 'long',
                month: 'long',
                day: 'numeric'
              })
            case 'consentOpenAt':
              return formatDate(this.consentOpenAt, { dateStyle: 'full' })
            case 'consentOpenAtShort':
              return formatDate(this.consentOpenAt, { dateStyle: 'long' })
            case 'reminderDate':
              return formatDate(this.reminderDate, { dateStyle: 'full' })
            case 'nextReminderDate':
              return formatDate(this.nextReminderDate, { dateStyle: 'full' })
            case 'nextReminderDateShort':
              return formatDate(this.nextReminderDate, { dateStyle: 'long' })
            case 'reminderWeeks': {
              const nextReminder = formatDate(this.nextReminderDate, {
                dateStyle: 'full'
              })
              const reminderWeeksText = filters.plural(
                this.reminderWeeks,
                'week'
              )
              return nextReminder
                ? formatWithSecondaryText(
                    `Send ${reminderWeeksText} before each session`,
                    `First: ${nextReminder}`
                  )
                : `Send ${reminderWeeksText} before each session`
            }
            case 'consentCloseAt':
              return formatDate(this.consentCloseAt, { dateStyle: 'full' })
            case 'patients':
              return filters.plural(this.patients.length, 'child')
            case 'consents':
              return this.unmatchedConsents.length > 0
                ? filters.plural(this.unmatchedConsents.length, 'child')
                : undefined
            case 'clinicType':
              return this.clinicType
            case 'programmes':
              return this.programmes.flatMap(({ nameTag }) => nameTag).join(' ')
            case 'catchUps':
              return this.canVaccinateForOtherProgrammes
            case 'psdUsage':
              return this.psdUsage === PsdUsage.None
                ? ''
                : getPsdUsageText(this, this.psdUsage, 'protocols').text
            case 'protocolNurse':
              return this.#formatProtocols(
                (programme_id) => this.getNurseProtocolFor(programme_id),
                VaccinationProtocol.PGD
              )
            case 'protocolHCA':
              if (this.protocolForHCAs === VaccinationProtocol.PSD) {
                return VaccinationProtocol.PSD
              }

              // HCAs can’t vaccinate under a PGD, so only mention their VGD programmes
              return this.#formatProtocols(
                (programme_id) => this.getHCAProtocolFor(programme_id),
                null
              )
            case 'consentUrl':
              return (
                this.consentUrl &&
                formatLink(
                  this.consentUrl,
                  'View the online consent form (opens in new tab)',
                  { target: '_blank' }
                )
              )
            case 'consentWindow':
              return getConsentWindowData().consentWindow
            case 'consentWindowSentence':
              return getConsentWindowData().consentWindowSentence
            case 'percentageBooked':
              return this.type === SessionType.Clinic
                ? formatPercentBooked(this.percentBooked)
                : undefined
            case 'location':
              return Object.values(this.location).filter(Boolean).join(', ')
            case 'clinic':
              return this.clinic && this.clinic.name
            case 'venueInformation':
              return this.venueInformation
                ? formatMarkdown(this.venueInformation, { inline: true })
                : 'None given'
            case 'school':
              return this.school && this.school.name
            case 'school_id':
              return this.school && this.school.formatted.id
            case 'yearGroups':
              return this.yearGroups && formatYearGroups(this.yearGroups)
            case 'vaccinationPeriods':
              return getVaccinationPeriodData().startAndEndTimes
            case 'vaccinators':
              return getVaccinationPeriodData().vaccinatorCounts
            case 'appointmentLengths': {
              if (!this.isSetUpForLongerAppointments) {
                return `${this.slotLength} minutes`
              }

              let singleSlotSuffix, doubleSlotSuffix
              if (this.isFluOnlyClinic) {
                singleSlotSuffix = 'nasal spray'
                doubleSlotSuffix = 'injection'
              } else if (this.vaccinationCountForLongAppointment === 2) {
                singleSlotSuffix = 'a single vaccination'
                doubleSlotSuffix = '2 or more vaccinations'
              } else {
                // This won't be sufficient if we ever offer beyond 3 vaccinations
                singleSlotSuffix = '1 or 2 vaccinations'
                doubleSlotSuffix = '3 or more vaccinations'
              }

              const singleSlotAppointment = `${this.slotLength} minutes for ${singleSlotSuffix}`
              const doubleSlotAppointment = `${this.slotLength * 2} minutes for ${doubleSlotSuffix}`
              return [singleSlotAppointment, doubleSlotAppointment].join('<br>')
            }
            case 'totalSlots': {
              return `${this.totalSlotCount}`
            }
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
    return `/sessions/${this.id}`
  }

  /**
   * Update register
   *
   * @param {string} patient_uuid
   * @param {RegistrationStatus} registration
   */
  updateRegister(patient_uuid, registration) {
    this.register[patient_uuid] = registration
  }
}

Session.relate('clinic_id', () => Clinic, 'clinic')
Session.relate('school_id', () => School, 'school')

/**
 * @import { RegistrationStatus, SessionConsentContacts, SessionMMRConsent, SessionPreset } from '../enums.js'
 * @import { BaseModelOptions } from './base.js'
 * @import { ProgrammeOptions } from './programme.js'
 */
