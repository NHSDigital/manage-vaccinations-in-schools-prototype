import {
  ConsentStatus,
  DownloadStatus,
  InstructionStatus,
  PatientClinicStatus,
  PatientSchoolStatus,
  PatientStatus,
  RegistrationStatus,
  ReplyDecision,
  SchoolStatus,
  SchoolUploadStatus,
  ScreenStatus,
  SessionType,
  UploadStatus,
  VaccinationOutcome,
  VaccinationSyncStatus
} from '../enums.js'

const CONSENT_STATUS_COLOURS = {
  [ConsentStatus.NoResponse]: 'grey',
  [ConsentStatus.NotDelivered]: 'orange',
  [ConsentStatus.Inconsistent]: 'orange',
  [ConsentStatus.Given]: 'green',
  [ConsentStatus.GivenForAlternativeInjection]: 'green',
  [ConsentStatus.GivenForIntranasal]: 'green',
  [ConsentStatus.Declined]: 'yellow',
  [ConsentStatus.Refused]: 'red',
  [ConsentStatus.FinalRefusal]: 'red'
}

const DOWNLOAD_STATUS_COLOURS = {
  [DownloadStatus.Processing]: 'grey',
  [DownloadStatus.Ready]: 'green'
}

const PATIENT_CLINIC_STATUS_COLOURS = {
  [PatientClinicStatus.Ready]: 'green',
  [PatientClinicStatus.Invited]: 'orange',
  [PatientClinicStatus.Booked]: 'blue'
}

const PATIENT_SCHOOL_STATUS_COLOURS = {
  [PatientSchoolStatus.Ready]: 'green',
  [PatientSchoolStatus.NoResponse]: 'orange',
  [PatientSchoolStatus.NoAction]: 'grey'
}

const PATIENT_STATUS_COLOURS = {
  [PatientStatus.Ineligible]: 'grey',
  [PatientStatus.Consent]: 'blue',
  [PatientStatus.SelfConsent]: 'blue',
  [PatientStatus.Triage]: 'blue',
  [PatientStatus.Refused]: 'orange',
  [PatientStatus.Deferred]: 'red',
  [PatientStatus.Due]: 'green'
}

const REGISTRATION_STATUS_COLOURS = {
  [RegistrationStatus.Present]: 'green',
  [RegistrationStatus.Absent]: 'red',
  [RegistrationStatus.Complete]: 'white'
}

const REPLY_DECISION_COLOURS = {
  [ReplyDecision.Given]: 'green',
  [ReplyDecision.OnlyAlternativeInjection]: 'green',
  [ReplyDecision.Declined]: 'yellow',
  [ReplyDecision.Refused]: 'red',
  [ReplyDecision.NoResponse]: 'grey'
}

const SCHOOL_STATUS_COLOURS = {
  [SchoolStatus.Open]: 'white',
  [SchoolStatus.Opening]: 'yellow',
  [SchoolStatus.Closing]: 'yellow',
  [SchoolStatus.Closed]: 'grey'
}

const SCREEN_STATUS_COLOURS = {
  [ScreenStatus.Vaccinate]: 'green',
  [ScreenStatus.VaccinateAlternativeFluInjectionOnly]: 'green',
  [ScreenStatus.VaccinateAlternativeMMRInjectionOnly]: 'green',
  [ScreenStatus.VaccinateIntranasalOnly]: 'green',
  [ScreenStatus.NeedsTriage]: 'blue',
  [ScreenStatus.InvitedToClinic]: 'orange',
  [ScreenStatus.DelayVaccination]: 'orange',
  [ScreenStatus.DoNotVaccinate]: 'red'
}

const SESSION_TYPE_COLOURS = {
  [SessionType.School]: 'blue',
  [SessionType.Clinic]: 'green',
  [SessionType.Home]: 'pink'
}

const UPLOAD_STATUS_COLOURS = {
  [UploadStatus.Requested]: 'purple',
  [UploadStatus.Pending]: 'blue',
  [SchoolUploadStatus.Submitted]: 'aqua-green',
  [UploadStatus.Approved]: 'green',
  [UploadStatus.Rejected]: 'yellow',
  [UploadStatus.Review]: 'blue',
  [UploadStatus.Failed]: 'red',
  [UploadStatus.Invalid]: 'red'
}

const VACCINATION_SYNC_STATUS_COLOURS = {
  [VaccinationSyncStatus.CannotSync]: 'orange',
  [VaccinationSyncStatus.NotSynced]: 'grey',
  [VaccinationSyncStatus.Synced]: 'green',
  [VaccinationSyncStatus.Failed]: 'red'
}

const VACCINATION_OUTCOME_COLOURS = {
  [VaccinationOutcome.DoNotVaccinate]: 'red',
  [VaccinationOutcome.Refused]: 'red',
  [VaccinationOutcome.Absent]: 'red',
  [VaccinationOutcome.Unwell]: 'red',
  [VaccinationOutcome.ConsentRefused]: 'orange',
  [VaccinationOutcome.DelayVaccination]: 'orange',
  [VaccinationOutcome.InvitedToClinic]: 'orange'
}

/**
 * Get clinic status properties
 *
 * @param {PatientClinicStatus|false} status - Clinic status
 * @returns {object} Status properties
 */
export function getPatientClinicStatusProperties(status) {
  return {
    colour: PATIENT_CLINIC_STATUS_COLOURS[status] ?? 'white',
    text: status
  }
}

/**
 * Get patient status properties for school user
 *
 * @param {PatientSchoolStatus|false} status - Patient status for school user
 * @returns {object} Status properties
 */
export function getPatientSchoolStatusProperties(status) {
  return {
    colour: PATIENT_SCHOOL_STATUS_COLOURS[status] ?? 'white',
    text: status
  }
}

/**
 * Get consent status properties
 *
 * @param {ConsentStatus} status - Consent status
 * @returns {object} Status properties
 */
export function getConsentStatusProperties(status) {
  return { colour: CONSENT_STATUS_COLOURS[status], text: status }
}

/**
 * Get download status properties
 *
 * @param {DownloadStatus} status - Download status
 * @returns {object} Status properties
 */
export function getDownloadStatusProperties(status) {
  return { colour: DOWNLOAD_STATUS_COLOURS[status], text: status }
}

/**
 * Get instruction status properties
 *
 * @param {InstructionStatus|boolean} status - Instruction status
 * @returns {object|undefined} Status properties
 */
export function getInstructionStatusProperties(status) {
  if (!status) {
    return
  }

  return {
    colour: status === InstructionStatus.Given ? 'green' : 'grey',
    text: status
  }
}

/**
 * Get patient status properties
 *
 * @param {PatientStatus} status - Patient status
 * @param {PatientDueStatus} [vaccinationDue] - Patient due status
 * @returns {object} Status properties
 */
export function getPatientStatusProperties(status, vaccinationDue) {
  return {
    colour: PATIENT_STATUS_COLOURS[status] ?? 'white',
    text: status === PatientStatus.Due ? (vaccinationDue ?? status) : status
  }
}

/**
 * Get registration status properties
 *
 * @param {RegistrationStatus} status - Registration status
 * @returns {object} Status properties
 */
export function getRegistrationStatusProperties(status) {
  return {
    colour: REGISTRATION_STATUS_COLOURS[status] ?? 'grey',
    text: status
  }
}

/**
 * Get reply decision status properties
 *
 * @param {ReplyDecision} decision - Reply decision
 * @returns {object} Decision properties
 */
export function getReplyDecisionProperties(decision) {
  return {
    colour: REPLY_DECISION_COLOURS[decision] ?? 'blue',
    text:
      decision === ReplyDecision.OnlyAlternativeInjection
        ? ReplyDecision.Given
        : decision
  }
}

/**
 * Get school status properties
 *
 * @param {SchoolStatus} status - School status
 * @returns {object} Status properties
 */
export function getSchoolStatusProperties(status) {
  return {
    colour: SCHOOL_STATUS_COLOURS[status],
    text: status
  }
}

/**
 * Get screen status properties
 *
 * @param {ScreenStatus|boolean} status - Screen status
 * @returns {object} Status properties
 */
export function getScreenStatusProperties(status) {
  const hasStatus = String(status) in SCREEN_STATUS_COLOURS

  // For the tag only, simplify the various 'Safe to vaccinate' statuses. This
  // might be clinically ambiguous, but other parts of the UI give the precise
  // safe-to-vaccinate reason.
  const statusText = String(status).startsWith(ScreenStatus.Vaccinate)
    ? ScreenStatus.Vaccinate
    : status

  return {
    colour: hasStatus ? SCREEN_STATUS_COLOURS[status] : 'green',
    text: hasStatus ? statusText : 'No triage needed'
  }
}

/**
 * Get session type properties
 *
 * @param {SessionType} type - Session type
 * @returns {object} Session type properties
 */
export function getSessionTypeProperties(type) {
  return {
    colour: SESSION_TYPE_COLOURS[type] ?? 'white',
    text: type
  }
}

/**
 * Get upload status properties
 *
 * @param {UploadStatus|SchoolUploadStatus} status - Upload status
 * @returns {object} Status properties
 */
export function getUploadStatusProperties(status) {
  return {
    colour: UPLOAD_STATUS_COLOURS[status] ?? 'white',
    text: status
  }
}

/**
 * Get vaccination sync status properties
 *
 * @param {VaccinationSyncStatus} status - Vaccination sync status
 * @returns {object} Status properties
 */
export function getVaccinationSyncStatusProperties(status) {
  return {
    colour: VACCINATION_SYNC_STATUS_COLOURS[status] ?? 'blue',
    text: status
  }
}

/**
 * Get vaccination outcome properties
 *
 * @param {VaccinationOutcome} outcome - Vaccination outcome
 * @returns {object} Outcome properties
 */
export function getVaccinationOutcomeProperties(outcome) {
  return {
    colour: VACCINATION_OUTCOME_COLOURS[outcome] ?? 'white',
    text: outcome
  }
}

/**
 * @import { PatientDueStatus } from '../enums.js'
 */
