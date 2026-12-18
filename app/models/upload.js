import { fakerEN_GB as faker } from '@faker-js/faker'
import _ from 'lodash'

import uploadChecks from '../datasets/upload-checks.js'
import {
  ContactType,
  SchoolUploadStatus,
  TeamUploadStatus,
  UploadCheckLevel,
  UploadRecordMatch,
  UploadRecordResolution,
  UploadStatus,
  UploadType
} from '../enums.js'
import {
  ContactRelationship,
  Patient,
  School,
  UploadRecord,
  User
} from '../models.js'
import { formatDate, today } from '../utils/date.js'
import { getUploadStatusProperties } from '../utils/enum-properties.js'
import { getUploadMoves } from '../utils/moves.js'
import {
  formatList,
  formatNhsNumber,
  formatProgress,
  formatTag,
  formatWithSecondaryText,
  formatYearGroup,
  formatYearGroups,
  stringToArray
} from '../utils/string.js'

import { BaseModel } from './base.js'
import { CLOSE_MATCH_FIELD_GROUPS } from './upload-record.js'

/**
 * @typedef {BaseModelOptions & object} UploadOptions
 * @property {string} [id] - Upload ID
 * @property {UploadFormat} [format] - Upload format
 * @property {UploadType} [type] - Upload type
 * @property {string} [fileName] - Original file name
 * @property {Date} [requestedAt] - Upload requested from school at
 * @property {string} [requestedBy_uid] - Upload requested from school by
 * @property {Date} [uploadedAt] - File uploaded at
 * @property {string} [uploadedBy_uid] - File uploaded by
 * @property {Date} [submittedAt] - Sent for approval by school at
 * @property {string} [submittedBy_uid] - Sent for approval by school by
 * @property {Date} [approvedAt] - Approved at
 * @property {string} [approvedBy_uid] - Approved by
 * @property {Date} [rejectedAt] - Rejected at
 * @property {string} [rejectedBy_uid] - Rejected by
 * @property {string} [rejectionReason] - Rejection reason
 * @property {object} [validations] - File validations, keyed by row number
 * @property {Record<string, Array<ContactOptions>>} [contactChanges] -
 *   New contact points for parents found in the file, keyed by contact UUID
 * @property {Array<ContactRelationshipOptions>} [newContactRelationships] -
 *   Parents found in the file who aren’t in Mavis
 * @property {Array<string>} [archivedContactRelationship_uuids] - Parents in
 *   Mavis who aren’t in the file, who approving the upload archives
 * @property {Array<number>} [yearGroups] - Year groups
 * @property {Array<UploadRecordOptions>} [records] - Records in the file, and
 *   what each would change in Mavis
 * @property {Array<string>} [assignee_emails] - School emails request sent to
 */

/**
 * URNs used for children whose school is not known, and who are home-educated
 */
const UNKNOWN_SCHOOL_URN = '888888'
const HOME_EDUCATED_URN = '999999'

/**
 * Get each group of fields, formatted to show what changes
 */
const FIELD_VALUES = {
  name: ({ firstName, lastName }) =>
    [firstName, lastName].filter(Boolean).join(' '),
  dob: ({ dob }) => dob && formatDate(new Date(dob), { dateStyle: 'long' }),
  gender: ({ gender }) => gender,
  address: ({ address }) =>
    address && Object.values(address).filter(Boolean).join('<br>'),
  nhsNumber: ({ nhsn }) => formatNhsNumber(nhsn),
  yearGroup: ({ yearGroup }) => formatYearGroup(yearGroup),
  registration: ({ registrationGroup }) => registrationGroup
}

/**
 * Get what approving an upload would change in a child’s record
 *
 * @param {UploadRecord} [record] - Record in the file
 * @returns {Array<{field: string, before: string, after: string}>} Changes
 *   to each group of fields
 */
function getFieldChanges(record) {
  const patient = record?.patient

  // Nothing changes in a record that was kept, or added as a new record
  const isUnchanged = [
    UploadRecordResolution.Rejected,
    UploadRecordResolution.KeptBoth
  ].includes(record?.resolution)

  if (!patient || isUnchanged) {
    return []
  }

  const current = {
    firstName: patient.firstName,
    lastName: patient.lastName,
    dob: patient.dob,
    gender: patient.gender,
    address: patient.address,
    nhsn: patient.nhsn,
    yearGroup: patient.yearGroup,
    registrationGroup: patient.registrationGroup,
    // Once changes are accepted, the record in Mavis has the values in the
    // file, so show the values they replaced
    ...record.previous
  }
  const uploaded = { ...current, ...record.changes }

  return record.changedFields.map((field) => ({
    field,
    before: FIELD_VALUES[field](current),
    after: FIELD_VALUES[field](uploaded)
  }))
}

/**
 * Sort changes by the row number of their record in the file
 * Changes for children who aren’t in the file come last.
 *
 * @param {Array<UploadChange>} changes - Changes
 * @returns {Array<UploadChange>} Sorted changes
 */
function sortByRow(changes) {
  return _.sortBy(changes, ({ row }) => row ?? Infinity)
}

/**
 * Filters for the changes approving an upload would make
 *
 * Used both to count changes for the review screen, and to list them, so the
 * numbers on the review screen always match the lists they link to.
 */
// Close matches are possible duplicates (matched on demographics) or
// records with changes to review (matched on NHS number), as in Mavis.
// Once resolved, a close match kept as a new record counts as new, and one
// whose changes were accepted counts as updated. One where the existing
// record was kept doesn’t count, as approving the upload didn’t change it.
const RECORD_OUTCOMES = {
  new: (record) =>
    record.isNew || record.resolution === UploadRecordResolution.KeptBoth,
  updated: (record) =>
    record.isUpdated || record.resolution === UploadRecordResolution.Accepted,
  closeMatch: (record) => record.isCloseMatch,
  possibleDuplicate: (record) =>
    record.isOutstanding && record.matchedOn === UploadRecordMatch.Demographics,
  changesToReview: (record) =>
    record.isOutstanding && record.matchedOn === UploadRecordMatch.NhsNumber
}

const MOVES = {
  joining: (move, upload) => move.to_urn === upload.school_id,
  leaving: (move, upload) => move.from_urn === upload.school_id,
  toSchool: ({ to_urn }) =>
    to_urn !== UNKNOWN_SCHOOL_URN && to_urn !== HOME_EDUCATED_URN,
  toUnknownSchool: ({ to_urn }) => to_urn === UNKNOWN_SCHOOL_URN,
  toHomeEducated: ({ to_urn }) => to_urn === HOME_EDUCATED_URN
}

const CONTACTS = {
  added: ({ isNewContact }) => isNewContact,
  updated: ({ isNewContact, isArchivedContact }) =>
    !isNewContact && !isArchivedContact,
  archived: ({ isArchivedContact }) => isArchivedContact,
  phone: ({ contactTypes }) => contactTypes.includes(ContactType.Phone),
  email: ({ contactTypes }) => contactTypes.includes(ContactType.Email)
}

/**
 * Get the level of a check, if its value passes one of its thresholds
 *
 * @param {UploadCheck} check - Check
 * @param {number} value - Value, as a share of an upload’s records
 * @returns {UploadCheckLevel|undefined} Level
 */
function getCheckLevel({ above = {}, below = {} }, value) {
  if (value > above.error || value < below.error) {
    return UploadCheckLevel.Error
  }

  if (value > above.warning || value < below.warning) {
    return UploadCheckLevel.Warning
  }
}

/**
 * Get the result of each check an upload doesn’t pass
 * Only child records and class lists are checked, as in Mavis.
 *
 * @param {Array<UploadCheck>} checks - Checks
 * @param {UploadType} type - Upload type
 * @param {object} summary - Upload summary (or the part of it checked)
 * @returns {Array<UploadCheckResult>} Results
 */
function getCheckResults(checks, type, summary) {
  if (summary.records === 0 || type === UploadType.Report) {
    return []
  }

  return checks
    .filter(({ types }) => !types || types.includes(type))
    .filter(({ minRecords = 0 }) => summary.records >= minRecords)
    .map((check) => {
      const count = _.get(summary, check.measure)
      const value = count / summary.records
      const level = getCheckLevel(check, value)
      const thresholds = check.below || check.above

      return (
        level && {
          ...check,
          section: check.section || check.measure.split('.')[0],
          count,
          value,
          level,
          threshold: thresholds[level.toLowerCase()]
        }
      )
    })
    .filter(Boolean)
}

/**
 * @typedef {object} UploadCheckOutcome
 * @property {string} section - Part of the summary checked (for example,
 *   `childRecords`), to show the check with
 * @property {number} count - Number checked
 * @property {number} value - Number checked, as a share of the upload’s
 *   records
 * @property {UploadCheckLevel} level - Level
 * @property {number} threshold - Threshold passed, as a share of records
 */

/**
 * @typedef {UploadCheck & UploadCheckOutcome} UploadCheckResult
 */

/**
 * @typedef {object} UploadChangeFilters
 * @property {'new'|'updated'|'closeMatch'|'possibleDuplicate'|'changesToReview'} [outcome]
 *   - Record outcome
 * @property {string} [field] - Group of fields that differs in a close match
 *   (for example, `dob`)
 * @property {'joining'|'leaving'|'toSchool'|'toUnknownSchool'|'toHomeEducated'} [move]
 *   - School move
 * @property {'added'|'updated'|'archived'|'phone'|'email'} [contacts] -
 *   Parent contact change
 */

/**
 * @typedef {object} UploadChange
 * @property {Patient} patient - Child the change is for
 * @property {UploadRecord} [record] - Child’s record in the file (children
 *   leaving a school aren’t in it)
 * @property {number} [row] - Row number of the record in the file
 * @property {Array<{field: string, before: string, after: string}>} [fieldChanges]
 *   - Changes to the child’s record
 * @property {Move} [move] - School move
 * @property {ContactRelationship} [contactRelationship] - Parent contact
 * @property {boolean} [isNewContact] - Parent contact is new to Mavis
 * @property {boolean} [isArchivedContact] - Parent contact isn’t in the file,
 *   so is archived
 * @property {Array<ContactType>} [contactTypes] - Contact details changed
 * @property {Array<{type: ContactType, before: string, after: string}>} [contactChanges]
 *   - Changes to the parent’s contact details
 * @property {Array<UploadChange>} [parentChanges] - Changes to each of the
 *   child’s parents
 */

/**
 * @typedef {object} UploadSummary
 * @property {number} records - Records in the file
 * @property {object} pds - Records matched to a PDS record
 * @property {number} pds.matches - Number of records
 * @property {number} pds.rate - Share of records (0 to 1)
 * @property {object} childRecords - Changes to child records
 * @property {number} childRecords.new - Records approving adds
 * @property {number} childRecords.updated - Records approving updates
 * @property {number} childRecords.possibleDuplicate - Close matches matched
 *   on demographics
 * @property {number} childRecords.changesToReview - Close matches matched on
 *   NHS number
 * @property {object} childRecords.closeMatches - Records to review
 * @property {number} childRecords.closeMatches.total - Number of records
 * @property {Record<string, number>} childRecords.closeMatches.fields - Close
 *   matches where each group of fields differs (one record can differ in more
 *   than one group)
 * @property {object} schoolMoves - School moves
 * @property {number} schoolMoves.total - School moves to review
 * @property {number} schoolMoves.joining - Pupils joining the school
 * @property {number} schoolMoves.leaving - Pupils leaving the school
 * @property {number} schoolMoves.toSchool - Children moving to another school
 * @property {number} schoolMoves.toUnknownSchool - Children moving to an
 *   unknown school
 * @property {number} schoolMoves.toHomeEducated - Children moving to home
 *   education
 * @property {object} parentContacts - Changes to parent contacts
 * @property {number} parentContacts.added - Parents approving adds
 * @property {number} parentContacts.updated - Parents approving updates
 * @property {number} parentContacts.archived - Parents approving archives
 * @property {number} parentContacts.phone - Parents whose phone number
 *   approving updates
 * @property {number} parentContacts.email - Parents whose email address
 *   approving updates
 */

/**
 * @class Upload
 */
export class Upload extends BaseModel {
  static contextKey = 'uploads'
  static identifierKey = 'id'
  static ns = 'upload'

  /**
   * @param {UploadOptions} options - Options
   * @param {object} [context] - Context
   */
  constructor(options, context) {
    super(options, context)

    /** @type {string|undefined} */
    this.requestedBy_uid

    /** @type {User|undefined} */
    this.requestedBy

    /** @type {string|undefined} */
    this.uploadedBy_uid

    /** @type {User|undefined} */
    this.uploadedBy

    /** @type {string|undefined} */
    this.submittedBy_uid

    /** @type {User|undefined} */
    this.submittedBy

    /** @type {string|undefined} */
    this.approvedBy_uid

    /** @type {User|undefined} */
    this.approvedBy

    /** @type {string|undefined} */
    this.rejectedBy_uid

    /** @type {User|undefined} */
    this.rejectedBy

    /** @type {string|undefined} */
    this.school_id

    /** @type {School|undefined} */
    this.school

    this.context = context
    this.id = options?.id || faker.string.hexadecimal({ length: 8, prefix: '' })
    this.format = options?.format
    this.type = options?.type || UploadType.Cohort
    this.fileName = options?.fileName
    this.requestedAt = options?.requestedAt && new Date(options.requestedAt)
    this.uploadedAt = options?.uploadedAt && new Date(options.uploadedAt)
    this.submittedAt = options?.submittedAt && new Date(options.submittedAt)
    this.approvedAt = options?.approvedAt && new Date(options.approvedAt)
    this.rejectedAt = options?.rejectedAt && new Date(options.rejectedAt)
    this.rejectionReason = options?.rejectionReason
    this.validations = options?.validations || {}
    this.contactChanges = options?.contactChanges || {}
    const newContactRelationships = options?.newContactRelationships || []
    this.newContactRelationships = newContactRelationships.map(
      (contactRelationship) =>
        new ContactRelationship(contactRelationship, context)
    )
    this.archivedContactRelationship_uuids = stringToArray(
      options?.archivedContactRelationship_uuids
    )
    this.records = (options?.records || []).map(
      (record) => new UploadRecord(record, context)
    )
    this.assignee_emails = stringToArray(options?.assignee_emails)

    if (this.type === UploadType.School) {
      this.yearGroups = stringToArray(options?.yearGroups)
    }
  }

  /**
   * Get patient record UUIDs
   *
   * @returns {Array<string>} Patient record UUIDs
   */
  get patient_uuids() {
    return this.records.map(({ patient_uuid }) => patient_uuid)
  }

  /**
   * File has validation errors
   *
   * @returns {boolean} File has validation errors
   */
  get hasValidationErrors() {
    return Object.keys(this.validations).length > 0
  }

  /**
   * Get upload progress
   * Fake this by getting number of seconds since file was uploaded. Files with
   * validation errors are rejected immediately, before any processing.
   *
   * @returns {number} Progress
   */
  get progress() {
    if (!this.uploadedAt) {
      return 0
    }

    if (this.hasValidationErrors) {
      return 100
    }

    const seconds = (today().getTime() - this.uploadedAt.getTime()) / 1000
    const speedIncrease = 8

    return Math.min(Math.floor(seconds * speedIncrease), 100)
  }

  /**
   * File passed validation
   * Only these files are compared with records in Mavis, to find school moves,
   * new contact details and year group changes
   *
   * @returns {boolean} File passed validation
   */
  get hasPassedChecks() {
    return Boolean(this.uploadedAt) && !this.hasValidationErrors
  }

  /**
   * Records need checking by a school admin before being sent for approval
   *
   * @returns {boolean} Needs checking
   */
  get needsChecking() {
    return this.status === UploadStatus.Pending
  }

  /**
   * Records submitted to SAIS team for approval
   *
   * @returns {boolean} Submitted
   */
  get isSubmitted() {
    return this.schoolStatus === SchoolUploadStatus.Submitted
  }

  /**
   * Upload failed a check, or has validation errors, so can’t be reviewed
   * The file can be replaced with a corrected one, or the upload deleted.
   *
   * @returns {boolean} Upload failed or is invalid
   */
  get isFailedOrInvalid() {
    return [UploadStatus.Failed, UploadStatus.Invalid].includes(this.status)
  }

  /**
   * Records need review before approval
   *
   * @returns {boolean} Needs review
   */
  get needsReview() {
    return this.status == UploadStatus.Review
  }

  /**
   * School moves reported by this upload are visible to SAIS teams
   * Only once the upload needs review or has been approved; until then it may
   * be private to a school admin, or the upload may have been rejected.
   *
   * @returns {boolean} School moves are visible to SAIS teams
   */
  get movesAreVisibleToTeam() {
    return [UploadStatus.Review, UploadStatus.Approved].includes(this.status)
  }

  /**
   * Get status
   * Derived from which steps have happened, checked in reverse pipeline order:
   * a decision (approved or rejected) always wins, then whether a file has
   * been uploaded, then the outcome of processing that file (invalid, or
   * failed by a check), and finally whose review is outstanding.
   *
   * @returns {UploadStatus} Status
   */
  get status() {
    if (this.approvedAt) return UploadStatus.Approved
    if (this.rejectedAt) return UploadStatus.Rejected
    if (!this.uploadedAt) return UploadStatus.Requested
    if (this.progress < 100) return UploadStatus.Processing
    if (this.hasValidationErrors) return UploadStatus.Invalid
    if (this.failedCheck) return UploadStatus.Failed

    // School users check their upload before sending it to a SAIS team
    if (this.uploadedBy?.isSchoolUser && !this.submittedAt) {
      return UploadStatus.Pending
    }

    return UploadStatus.Review
  }

  /**
   * Upload is private to the school admin who uploaded it
   * A school admin’s upload is private until they send it for approval
   *
   * @returns {boolean} Upload is private to school admin
   */
  get isPrivateToSchool() {
    return Boolean(this.uploadedBy?.isSchoolUser && !this.submittedAt)
  }

  /**
   * Get status, as shown to SAIS teams
   * While an upload is private to a school admin, a SAIS team that requested
   * it sees it as still requested, and other SAIS teams can’t see it at all
   *
   * @returns {TeamUploadStatus|undefined} Status
   */
  get teamStatus() {
    if (this.isPrivateToSchool) {
      return this.requestedAt ? TeamUploadStatus.Requested : undefined
    }

    if (this.status === UploadStatus.Approved && this.hasIssues) {
      return TeamUploadStatus.ApprovedWithIssues
    }

    return /** @type {TeamUploadStatus} */ (this.status)
  }

  /**
   * Upload has issues to resolve: close matches or school moves
   * Parent contacts are applied without review, so are never issues.
   *
   * @returns {boolean} Upload has issues to resolve
   */
  get hasIssues() {
    return (
      this.records.some((record) => record.isOutstanding) ||
      this.moves.length > 0
    )
  }

  /**
   * Get status, as shown to school users
   * An upload that needs review by a SAIS team has been sent for approval
   *
   * @returns {SchoolUploadStatus} Status
   */
  get schoolStatus() {
    return this.status === UploadStatus.Review
      ? SchoolUploadStatus.Submitted
      : /** @type {SchoolUploadStatus} */ (this.status)
  }

  /**
   * Get uploaded patient records
   *
   * @returns {Array<Patient>} Patients
   */
  get patients() {
    if (this.context?.patients && this.patient_uuids) {
      let patients = this.patient_uuids.map((uuid) =>
        Patient.findOne(uuid, this.context)
      )

      if (this.type === UploadType.Report) {
        patients = patients.filter((patient) => patient.vaccinations.length > 0)
      }

      return patients
    }

    return []
  }

  /**
   * Get number of records matched to a PDS record
   *
   * @returns {number} Number of records matched to a PDS record
   */
  get pdsMatchCount() {
    return this.records.filter((record) => record.pdsMatch).length
  }

  /**
   * Get number of children whose year group in the file differs from Mavis,
   * for each difference
   * For example, 12 children in Year 8 in Mavis who are in Year 9 in the file
   *
   * @returns {Array<{from: number, to: number, count: number}>} Year group
   *   changes, in year group order
   */
  get yearGroupChangeCounts() {
    const counts = new Map()

    for (const record of this.records) {
      if (record.changes.yearGroup === undefined) {
        continue
      }

      const from = record.patient?.yearGroup
      const change = counts.get(from) || {
        from,
        to: record.changes.yearGroup,
        count: 0
      }
      change.count++
      counts.set(from, change)
    }

    return [...counts.values()].sort((a, b) => a.from - b.from)
  }

  /**
   * Get types of school move an upload can report
   * Only class lists have a school for children to join or leave.
   *
   * @returns {Array<string>} Types of school move
   */
  get moveTypes() {
    return this.type === UploadType.School
      ? ['joining', 'leaving']
      : ['toSchool', 'toUnknownSchool', 'toHomeEducated']
  }

  /**
   * Get school moves reported by this upload that haven’t been resolved
   * Confirmed moves are deleted, and ignored moves are left out.
   *
   * @returns {Array<Move>} School moves
   */
  get moves() {
    return getUploadMoves(this.id, this.context).filter(
      (move) => !move.isIgnored
    )
  }

  /**
   * Find a child’s record in the file
   *
   * @param {string} patient_uuid - Patient UUID
   * @returns {UploadRecord|undefined} Record
   */
  findRecord(patient_uuid) {
    return this.records.find((record) => record.patient_uuid === patient_uuid)
  }

  /**
   * Get the row number of a record in the file
   * Numbered from 1, as validation errors are.
   *
   * @param {UploadRecord} [record] - Record
   * @returns {number|undefined} Row number
   */
  getRow(record) {
    const index = this.records.indexOf(record)

    return index === -1 ? undefined : index + 1
  }

  /**
   * Get changes to parent contacts, one for each parent: parents in the file
   * who are new to Mavis, parents whose contact details the file updates,
   * and parents in Mavis who aren’t in the file, whose contact details are
   * archived
   *
   * @returns {Array<UploadChange>} Changes
   */
  get contactRelationshipChanges() {
    // Parents of new records, and parents the file adds to records in Mavis
    const newRecordContactRelationships = this.records
      .filter((record) => record.isNew && record.patient)
      .flatMap(({ patient }) =>
        patient.contactRelationships.filter(({ uuid }) =>
          patient.contactRelationship_uuids.includes(uuid)
        )
      )

    const added = [
      ...newRecordContactRelationships,
      ...this.newContactRelationships
    ].map((contactRelationship) => ({
      contactRelationship,
      isNewContact: true,
      contactTypes: []
    }))

    const updated = Object.entries(this.contactChanges)
      .map(([uuid, contacts]) => {
        const contactRelationship = ContactRelationship.findOne(
          uuid,
          this.context
        )

        return {
          contactRelationship,
          isNewContact: false,
          contactTypes: _.uniq(contacts.map(({ type }) => type)),
          contactChanges: contacts.map(({ type, value }) => ({
            type,
            before: contactRelationship?.activeContacts.find(
              (contact) => contact.type === type
            )?.value,
            after: value
          }))
        }
      })
      .filter(({ contactRelationship }) => contactRelationship)

    const archived = this.archivedContactRelationship_uuids
      .map((uuid) => ContactRelationship.findOne(uuid, this.context))
      .filter(Boolean)
      .map((contactRelationship) => ({
        contactRelationship,
        isNewContact: false,
        isArchivedContact: true,
        contactTypes: [],
        contactChanges: contactRelationship.sortedContacts.map(
          ({ type, value }) => ({ type, before: value, after: undefined })
        )
      }))

    return [...added, ...updated, ...archived].map((change) => {
      const record = this.findRecord(change.contactRelationship.patient_uuid)

      return {
        ...change,
        patient: change.contactRelationship.patient,
        record,
        row: this.getRow(record)
      }
    })
  }

  /**
   * Find changes approving the upload would make, in the order of their
   * records in the file. Without filters, gets every record in the file.
   *
   * @param {UploadChangeFilters} [filters] - Filters
   * @returns {Array<UploadChange>} Changes
   */
  findChanges(filters = {}) {
    const { outcome, field, move, contacts } = filters

    if (move) {
      const isMove = MOVES[move] || (() => true)
      const moves = this.moves
        .filter((schoolMove) => isMove(schoolMove, this))
        .map((schoolMove) => {
          const record = this.findRecord(schoolMove.patient_uuid)

          return {
            patient: schoolMove.patient,
            record,
            row: this.getRow(record),
            move: schoolMove
          }
        })

      return sortByRow(moves)
    }

    if (contacts) {
      return sortByRow(
        this.contactRelationshipChanges.filter(
          (change) => !CONTACTS[contacts] || CONTACTS[contacts](change)
        )
      )
    }

    return this.records
      .filter(
        (record) =>
          !RECORD_OUTCOMES[outcome] || RECORD_OUTCOMES[outcome](record)
      )
      .filter(
        (record) =>
          !CLOSE_MATCH_FIELD_GROUPS[field] ||
          record.changedFields.includes(field)
      )
      .map((record) => ({
        patient: record.patient,
        record,
        row: this.getRow(record),
        fieldChanges: getFieldChanges(record)
      }))
  }

  /**
   * Find changes in a part of the review screen, of one type or all of them
   *
   * @param {'childRecords'|'schoolMoves'|'parentContacts'} section - Section
   * @param {string} [type] - Type of change (for example, `new` or `joining`)
   * @returns {Array<UploadChange>} Changes
   */
  findSectionChanges(section, type) {
    switch (section) {
      case 'childRecords':
        if (RECORD_OUTCOMES[type]) {
          return this.findChanges({
            outcome: /** @type {UploadChangeFilters['outcome']} */ (type)
          })
        }

        // Every record approving the upload adds, updates or needs reviewing
        return this.findChanges().filter(({ record }) =>
          Object.values(RECORD_OUTCOMES).some((isOutcome) => isOutcome(record))
        )
      case 'schoolMoves':
        return this.findChanges({
          move: /** @type {UploadChangeFilters['move']} */ (
            MOVES[type] ? type : 'all'
          )
        })
      case 'parentContacts': {
        // One change for each child, with the changes to each of their parents
        const changes = this.findChanges({
          contacts: /** @type {UploadChangeFilters['contacts']} */ (
            CONTACTS[type] ? type : 'all'
          )
        })
        const byChild = _.groupBy(changes, ({ patient }) => patient?.uuid)

        return Object.values(byChild).map((parentChanges) => ({
          ...parentChanges[0],
          parentChanges
        }))
      }
      default:
        return this.findChanges()
    }
  }

  /**
   * Get summary of what approving the upload would change
   * Each number is the number of changes `findChanges` finds for the same
   * filters.
   *
   * @returns {UploadSummary} Summary
   */
  get summary() {
    const { records } = this
    const total = (filters) => this.findChanges(filters).length

    /**
     * Count changes for each of a set of filters
     *
     * @param {(value: string) => object} filters - Get filters for a value
     * @param {object} values - Values to count, as keys
     * @returns {any} Counts, keyed by value
     */
    const totals = (filters, values) =>
      Object.fromEntries(
        Object.keys(values).map((value) => [value, total(filters(value))])
      )

    return {
      records: records.length,
      pds: {
        matches: this.pdsMatchCount,
        rate: records.length ? this.pdsMatchCount / records.length : 0
      },
      childRecords: {
        new: total({ outcome: 'new' }),
        updated: total({ outcome: 'updated' }),
        possibleDuplicate: total({ outcome: 'possibleDuplicate' }),
        changesToReview: total({ outcome: 'changesToReview' }),
        closeMatches: {
          total: total({ outcome: 'closeMatch' }),
          fields: totals(
            (field) => ({ outcome: 'closeMatch', field }),
            CLOSE_MATCH_FIELD_GROUPS
          )
        }
      },
      schoolMoves: {
        total: this.moves.length,
        ...totals((move) => ({ move }), MOVES)
      },
      parentContacts: totals((contacts) => ({ contacts }), CONTACTS)
    }
  }

  /**
   * Get the check that failed the upload, if any
   * An error for a check that fails an upload (too few records matched to
   * PDS) means there is nothing to review. These checks only measure the
   * records matched to PDS, so are quick enough to work out the upload’s
   * status from.
   *
   * @returns {UploadCheckResult|undefined} Check
   */
  get failedCheck() {
    if (!this.hasPassedChecks) {
      return
    }

    const { records } = this
    const summary = {
      records: records.length,
      pds: {
        matches: this.pdsMatchCount,
        rate: records.length ? this.pdsMatchCount / records.length : 0
      }
    }

    return getCheckResults(
      uploadChecks.filter(({ failsUpload }) => failsUpload),
      this.type,
      summary
    ).find(({ level }) => level === UploadCheckLevel.Error)
  }

  /**
   * Get checks for reviewing the upload that it doesn’t pass, errors first,
   * then in order of priority
   *
   * @returns {Array<UploadCheckResult>} Checks
   */
  get checks() {
    const results = getCheckResults(
      uploadChecks.filter(({ failsUpload }) => !failsUpload),
      this.type,
      this.summary
    )

    return [
      ...results.filter(({ level }) => level === UploadCheckLevel.Error),
      ...results.filter(({ level }) => level === UploadCheckLevel.Warning)
    ]
  }

  /**
   * Find the first check the upload doesn’t pass for a number in its summary
   * (or any number within it), errors first
   *
   * @param {string} measure - Number in the summary (for example,
   *   `schoolMoves.joining` or `childRecords.closeMatches`)
   * @returns {UploadCheckResult|undefined} Check
   */
  findCheck(measure) {
    return this.checks.find(
      (check) =>
        check.measure === measure || check.measure.startsWith(`${measure}.`)
    )
  }

  /**
   * Get checks the upload doesn’t pass with an error
   *
   * @returns {Array<UploadCheckResult>} Checks
   */
  get checkErrors() {
    return this.checks.filter(({ level }) => level === UploadCheckLevel.Error)
  }

  /**
   * Upload has a check with an error
   * The user is asked to upload a corrected file, but can continue with this
   * one.
   *
   * @returns {boolean} Upload has a check with an error
   */
  get hasError() {
    return this.checkErrors.length > 0
  }

  /**
   * Get formatted values
   *
   * @returns {object} Formatted values
   */
  get formatted() {
    const dateOptions = {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    }

    /**
     * Format a step in the upload’s lifecycle as its date, with who did it
     * (and their role) below
     *
     * @param {Date} [at] - When the step happened
     * @param {User} [by] - Who did it
     * @returns {string|undefined} Formatted step
     */
    const formatStep = (at, by) => {
      if (!at) return undefined

      const date = formatDate(at, dateOptions)
      return by ? formatWithSecondaryText(date, `by ${by.nameAndRole}`) : date
    }

    /**
     * Format a status as a progress bar or tag
     *
     * @param {UploadStatus|TeamUploadStatus|SchoolUploadStatus} status - Status
     * @returns {string} Formatted status
     */
    const formatStatus = (status) =>
      status === UploadStatus.Processing
        ? formatProgress(this.progress)
        : formatTag(getUploadStatusProperties(status))

    return new Proxy(
      {},
      {
        get: (_target, prop) => {
          switch (prop) {
            case 'createdAt':
              return formatDate(this.createdAt, dateOptions)
            case 'createdBy':
              return this.createdBy?.fullName
            case 'updatedAt':
              return formatDate(this.updatedAt, dateOptions)
            case 'updatedBy':
              return this.updatedBy?.fullName
            case 'requested':
              return formatStep(this.requestedAt, this.requestedBy)
            case 'requestedAt':
              return formatDate(this.requestedAt, dateOptions)
            case 'uploaded':
              return formatStep(this.uploadedAt, this.uploadedBy)
            case 'uploadedAt':
              return formatDate(this.uploadedAt, dateOptions)
            case 'submitted':
              return formatStep(this.submittedAt, this.submittedBy)
            case 'submittedAt':
              return formatDate(this.submittedAt, dateOptions)
            case 'approved':
              return formatStep(this.approvedAt, this.approvedBy)
            case 'approvedAt':
              return formatDate(this.approvedAt, dateOptions)
            case 'rejected':
              return formatStep(this.rejectedAt, this.rejectedBy)
            case 'rejectedAt':
              return formatDate(this.rejectedAt, dateOptions)
            case 'assignees':
              return formatList(this.assignee_emails)
            case 'school':
              if (this.type !== UploadType.School) return undefined
              return this.school?.name
            case 'yearGroups': {
              if (this.type !== UploadType.School) return undefined
              return formatYearGroups(this.yearGroups)
            }
            case 'patients':
              return this.patients.length
            case 'pdsMatches': {
              if (!this.hasPassedChecks || this.type === UploadType.Report) {
                return undefined
              }

              const { rate } = this.summary.pds
              const check = uploadChecks.find(({ id }) => id === 'pds-matches')
              const level = getCheckLevel(check, rate)
              const colour =
                level === UploadCheckLevel.Error
                  ? 'red'
                  : level === UploadCheckLevel.Warning
                    ? 'orange'
                    : 'green'

              return formatWithSecondaryText(
                formatTag({
                  text: `${Math.round(rate * 1000) / 10}%`,
                  colour
                }),
                `${this.pdsMatchCount} records matched a child in PDS`,
                false
              )
            }
            case 'status':
              return formatStatus(this.status)
            case 'teamStatus':
              return this.teamStatus && formatStatus(this.teamStatus)
            case 'schoolStatus':
              return formatStatus(this.schoolStatus)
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
    return `/uploads/${this.id}`
  }

  /**
   * Get status, as shown to user
   *
   * @param {User} user - User
   * @returns {SchoolUploadStatus|TeamUploadStatus|undefined} Status
   */
  statusFor(user) {
    return user?.isSchoolUser ? this.schoolStatus : this.teamStatus
  }

  /**
   * Get type, as shown to user
   *
   * @param {User} user - User
   * @param {boolean} [inSentence] - Use within a sentence
   * @returns {UploadType|string|undefined} Type
   */
  typeFor(user, inSentence = false) {
    let type = this.type

    if (type === UploadType.School) {
      type = user?.isSchoolUser ? 'Pupil records' : type
    }

    return inSentence ? type.toLowerCase() : type
  }

  /**
   * Get name, as shown to user
   *
   * @param {User} user - User
   * @param {boolean} [inSentence] - Use within a sentence
   * @returns {string} Name
   */
  nameFor(user, inSentence = false) {
    const type = inSentence
      ? this.typeFor(user).toLowerCase()
      : this.typeFor(user)

    if (user.isSchoolUser && this.isSubmitted) {
      return `${type} (sent for approval on ${this.formatted.submittedAt})`
    }

    switch (this.status) {
      case UploadStatus.Requested:
        return `${type} (requested on ${this.formatted.requestedAt})`
      case UploadStatus.Approved:
        return `${type} (approved on ${this.formatted.approvedAt})`
      case UploadStatus.Rejected:
        return `${type} (rejected on ${this.formatted.rejectedAt})`
      default:
        return `${type} (uploaded on ${this.formatted.uploadedAt})`
    }
  }

  /**
   * Get visually hidden text, as announced to user in summary cards
   *
   * @param {User} user - User
   * @returns {string} Name
   */
  visuallyHiddenTextFor(user) {
    if (user.isSchoolUser && this.isSubmitted) {
      return `(sent for approval on ${this.formatted.submittedAt})`
    }

    switch (this.status) {
      case UploadStatus.Requested:
        return `(requested on ${this.formatted.requestedAt})`
      case UploadStatus.Approved:
        return `(approved on ${this.formatted.approvedAt})`
      case UploadStatus.Rejected:
        return `(rejected on ${this.formatted.rejectedAt})`
      default:
        return `(uploaded on ${this.formatted.uploadedAt})`
    }
  }

  /**
   * Get title, as shown to user
   *
   * @param {User} user - User
   * @returns {string} Title
   */
  titleFor(user) {
    if (this.needsChecking) {
      return `Step 2 of 2: Check before sending ${this.typeFor(user, true)}`
    } else if (this.needsReview && !user.isSchoolUser) {
      return `Review and approve ${this.typeFor(user, true)}`
    }

    return this.nameFor(user)
  }

  /**
   * Upload is visible to user
   *
   * @param {User} user - User
   * @returns {boolean} Upload is visible to user
   */
  isVisibleTo(user) {
    if (!user) {
      return false
    }

    // School admins can only see class lists uploaded by users in their team
    if (user.isSchoolUser) {
      return (
        this.type === UploadType.School &&
        this.uploadedBy?.team_id === user.team_id
      )
    }

    // SAIS teams can’t see uploads that are private to a school admin
    if (this.teamStatus === undefined) {
      return false
    }

    // SAIS teams can only see uploads created by users in their team
    // (including requests sent to schools) and uploads from other teams that
    // have been sent for approval
    return this.createdBy?.team_id === user.team_id || Boolean(this.submittedAt)
  }

  /**
   * Upload permits user to perform action
   * Call via `User.can(action, upload)` rather than directly.
   *
   * @param {User} user - User
   * @param {'approve'|'delete'|'reject'|'replace'|'resolve'|'submit'} action - Action
   * @returns {boolean} Upload permits user to perform action
   */
  permits(user, action) {
    if (!this.isVisibleTo(user)) {
      return false
    }

    const hasPatients = this.patients.length > 0

    if (user.isSchoolUser) {
      switch (action) {
        case 'submit':
          return this.needsChecking && hasPatients
        case 'replace':
          return this.isFailedOrInvalid
        case 'delete':
          return ![UploadStatus.Processing, UploadStatus.Approved].includes(
            this.status
          )
        default:
          return false
      }
    }

    switch (action) {
      case 'approve':
        return this.needsReview && hasPatients
      case 'reject':
        // Only a class list from a school can be sent back to it
        return (
          this.type === UploadType.School &&
          Boolean(this.uploadedBy?.isSchoolUser) &&
          this.needsReview &&
          hasPatients
        )
      case 'replace':
        // A failed or invalid upload, or one with an error, should be
        // corrected. A class list from a school is rejected instead, so the
        // school can correct it.
        return (
          (this.isFailedOrInvalid || (this.needsReview && this.hasError)) &&
          !this.uploadedBy?.isSchoolUser
        )
      case 'delete':
        return ![
          TeamUploadStatus.Requested,
          TeamUploadStatus.Processing,
          TeamUploadStatus.Approved,
          TeamUploadStatus.ApprovedWithIssues
        ].includes(this.teamStatus)
      case 'resolve':
        // Issues are resolved once the upload has been approved
        return this.status === UploadStatus.Approved && this.hasIssues
      default:
        return false
    }
  }
}

Upload.relate('requestedBy_uid', () => User, 'requestedBy')
Upload.relate('uploadedBy_uid', () => User, 'uploadedBy')
Upload.relate('submittedBy_uid', () => User, 'submittedBy')
Upload.relate('approvedBy_uid', () => User, 'approvedBy')
Upload.relate('rejectedBy_uid', () => User, 'rejectedBy')
Upload.relate('school_id', () => School, 'school')

/**
 * @import { UploadFormat } from '../enums.js'
 * @import { Move } from '../models.js'
 * @import { BaseModelOptions } from './base.js'
 * @import { UploadCheck } from '../datasets/upload-checks.js'
 * @import { ContactOptions } from './contact.js'
 * @import { ContactRelationshipOptions } from './contact-relationship.js'
 * @import { UploadRecordOptions } from './upload-record.js'
 */
