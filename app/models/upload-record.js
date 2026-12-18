import _ from 'lodash'

import {
  UploadRecordMatch,
  UploadRecordOutcome,
  UploadRecordResolution
} from '../enums.js'
import { Patient, School } from '../models.js'
import { stringToBoolean } from '../utils/string.js'

import { BaseModel } from './base.js'

/**
 * Details Mavis matches a record on, when it isn’t matched on NHS number
 * Three of the four need to match, or all of the first three if the record
 * has no postcode.
 */
const DEMOGRAPHICS = {
  firstName: 'first name',
  lastName: 'last name',
  dob: 'date of birth',
  postcode: 'postcode'
}

/**
 * Fields that can differ in a close match, grouped as Mavis reports them
 */
export const CLOSE_MATCH_FIELD_GROUPS = {
  name: ['firstName', 'lastName'],
  dob: ['dob'],
  gender: ['gender'],
  address: ['address'],
  nhsNumber: ['nhsn'],
  yearGroup: ['yearGroup'],
  registration: ['registrationGroup']
}

/**
 * Names of each group of fields, as used in a sentence
 */
const CLOSE_MATCH_FIELD_GROUP_NAMES = {
  name: 'name',
  dob: 'date of birth',
  gender: 'gender',
  address: 'address',
  nhsNumber: 'NHS number',
  yearGroup: 'year group',
  registration: 'registration group'
}

/**
 * Format a list of names, for example ‘first name, last name and postcode’
 *
 * @param {Array<string>} names - Names
 * @returns {string} Formatted list
 */
const formatNames = (names) => new Intl.ListFormat('en-GB').format(names)

/**
 * Normalise a value, so differences in case and spacing don’t count
 *
 * @param {*} value - Value
 * @returns {string} Normalised value
 */
const normalise = (value) =>
  String(value ?? '')
    .replace(/\s/g, '')
    .toLowerCase()

/**
 * Get the details used to match a record that differ from the child’s record
 * in Mavis
 *
 * @param {Patient} patient - Patient record in Mavis
 * @param {Record<string, any>} changes - Values in the file that differ from
 *   Mavis
 * @returns {Array<string>} Details that differ (for example, `dob`)
 */
export function getUnmatchedDemographics(patient, changes) {
  const values = {
    firstName: [patient.firstName, changes.firstName],
    lastName: [patient.lastName, changes.lastName],
    dob: [
      patient.dob && new Date(patient.dob).toDateString(),
      changes.dob && new Date(changes.dob).toDateString()
    ],
    postcode: [patient.address?.postalCode, changes.address?.postalCode]
  }

  return Object.keys(DEMOGRAPHICS).filter((key) => {
    const [before, after] = values[key]
    return after !== undefined && normalise(before) !== normalise(after)
  })
}

/**
 * @typedef {BaseModelOptions & object} UploadRecordOptions
 * @property {string} [patient_uuid] - Patient record UUID
 * @property {UploadRecordOutcome} [outcome] - Outcome, compared with Mavis
 * @property {UploadRecordMatch} [matchedOn] - How the record was matched to a
 *   record in Mavis (if it was)
 * @property {boolean} [pdsMatch] - Matched to a PDS record
 * @property {object} [changes] - Values in the file that differ from the
 *   record in Mavis, keyed by field
 * @property {string} [school_id] - School in the file, if a child record that
 *   says which school the child attends (class lists are for one school)
 * @property {UploadRecordResolution} [resolution] - How a close match was
 *   resolved, once the upload was approved
 * @property {object} [previous] - Values in Mavis that accepted changes
 *   replaced, keyed by field
 */

/**
 * A record in an uploaded file, and what it would change in Mavis
 *
 * Records are stored with their upload, rather than in a collection of their
 * own, as they only make sense alongside the file they came from: two uploads
 * can report different changes for the same child.
 *
 * @class UploadRecord
 */
export class UploadRecord extends BaseModel {
  static ns = 'uploadRecord'

  /**
   * @param {UploadRecordOptions} options - Options
   * @param {object} [context] - Context
   */
  constructor(options, context) {
    super(options, context)

    /** @type {string|undefined} */
    this.patient_uuid

    /** @type {Patient|undefined} */
    this.patient

    /** @type {string|undefined} */
    this.school_id

    /** @type {School|undefined} */
    this.school

    this.outcome = options?.outcome || UploadRecordOutcome.Unchanged
    this.matchedOn = options?.matchedOn
    this.pdsMatch = stringToBoolean(options?.pdsMatch)
    this.changes = options?.changes || {}
    this.resolution = options?.resolution
    this.previous = options?.previous
  }

  /**
   * Record is new to Mavis
   *
   * @returns {boolean} Record is new
   */
  get isNew() {
    return this.outcome === UploadRecordOutcome.New
  }

  /**
   * Record matches a record in Mavis, which approving the upload updates
   *
   * @returns {boolean} Record updates a record in Mavis
   */
  get isUpdated() {
    return this.outcome === UploadRecordOutcome.Updated
  }

  /**
   * Record is a close match to a record in Mavis, so needs reviewing
   *
   * @returns {boolean} Record is a close match
   */
  get isCloseMatch() {
    return this.outcome === UploadRecordOutcome.CloseMatch
  }

  /**
   * Get groups of fields that differ from the record in Mavis
   *
   * @returns {Array<string>} Groups of fields (for example, `dob`)
   */
  get changedFields() {
    return Object.keys(CLOSE_MATCH_FIELD_GROUPS).filter((group) =>
      CLOSE_MATCH_FIELD_GROUPS[group].some((key) => key in this.changes)
    )
  }

  /**
   * Get why a record was matched to a record in Mavis
   *
   * - on NHS number, which fields don’t match, as Mavis says, for example
   *   ‘Matched on NHS number. Name and address do not match.’
   * - on demographics, which match and which don’t, for example ‘Matched on
   *   first name, last name and date of birth. Postcode does not match.’
   *
   * @returns {string|undefined} Reason
   */
  get matchReason() {
    if (!this.patient) {
      return
    }

    if (this.matchedOn === UploadRecordMatch.NhsNumber) {
      const groups = this.changedFields
      if (groups.length === 0) {
        return
      }

      const names = groups.map((group) => CLOSE_MATCH_FIELD_GROUP_NAMES[group])
      const doesNot = groups.length === 1 ? 'does not' : 'do not'

      return `Matched on NHS number. ${_.upperFirst(formatNames(names))} ${doesNot} match.`
    }

    if (this.matchedOn !== UploadRecordMatch.Demographics) {
      return
    }

    const unmatched = getUnmatchedDemographics(this.patient, this.changes)
    const matched = Object.keys(DEMOGRAPHICS).filter(
      (key) => !unmatched.includes(key)
    )
    const list = (keys) => formatNames(keys.map((key) => DEMOGRAPHICS[key]))

    const reason = `Matched on ${list(matched)}.`
    if (unmatched.length === 0) {
      return reason
    }

    return `${reason} ${_.upperFirst(list(unmatched))} does not match.`
  }

  /**
   * Record is a close match that hasn’t been resolved yet
   *
   * @returns {boolean} Record is an outstanding issue
   */
  get isOutstanding() {
    return this.isCloseMatch && !this.resolution
  }

  /**
   * Record can be kept as a new record, alongside the record in Mavis
   * As in Mavis, only if it wasn’t matched on NHS number.
   *
   * @returns {boolean} Record can be kept as a new record
   */
  get canKeepBoth() {
    return this.isOutstanding && this.matchedOn !== UploadRecordMatch.NhsNumber
  }
}

UploadRecord.relate('patient_uuid', () => Patient, 'patient')
UploadRecord.relate('school_id', () => School, 'school')

/**
 * @import { BaseModelOptions } from './base.js'
 */
