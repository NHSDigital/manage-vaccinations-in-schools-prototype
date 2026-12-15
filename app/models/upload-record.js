import { UploadRecordMatch, UploadRecordOutcome } from '../enums.js'
import { Patient, School } from '../models.js'
import { stringToBoolean } from '../utils/string.js'

import { BaseModel } from './base.js'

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
   * Record matches a record in Mavis without needing review (whether or not
   * approving the upload changes it)
   *
   * @returns {boolean} Record matches a record in Mavis
   */
  get isMatched() {
    return [
      UploadRecordOutcome.Unchanged,
      UploadRecordOutcome.Updated
    ].includes(this.outcome)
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
}

UploadRecord.relate('patient_uuid', () => Patient, 'patient')
UploadRecord.relate('school_id', () => School, 'school')

/**
 * @import { BaseModelOptions } from './base.js'
 */
