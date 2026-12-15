import { UploadType } from '../enums.js'

/**
 * @typedef {object} UploadCheck
 * @property {string} id - Check ID, also used to look up its content
 * @property {string} measure - Number in an upload’s summary to check (for
 *   example, `childRecords.closeMatches.total`), as a share of its records
 * @property {{warning?: number, error?: number}} [above] - Give a warning or
 *   an error when the share is above these values
 * @property {{warning?: number, error?: number}} [below] - Give a warning or
 *   an error when the share is below these values
 * @property {Array<UploadType>} [types] - Upload types to check (by default,
 *   child records and class lists)
 * @property {number} [minRecords] - Only check uploads with at least this
 *   many records
 * @property {string} [section] - Part of the review screen to show the check
 *   on (by default, the first part of its measure, for example
 *   `childRecords`)
 * @property {boolean} [stopsReview] - When the check gives an error, show
 *   it on its own, without any other checks or changes
 */

/**
 * Checks for uploads that may be wrong
 *
 * An upload with an error should be corrected, but the user can choose to
 * continue with it, unless the error stops review. An upload with a warning
 * can be approved, but the user is asked to check it first. All values are placeholders,
 * except the PDS match rate, which Mavis already requires.
 *
 * Checks are in order of priority. Where an upload doesn’t pass more than
 * one check for the same part of the review screen, only the first is
 * shown (errors before warnings).
 *
 * @type {Array<UploadCheck>}
 */
export default [
  {
    id: 'pds-matches',
    measure: 'pds.matches',
    below: { error: 0.7 },
    minRecords: 10,
    section: 'childRecords',
    stopsReview: true
  },
  {
    id: 'close-matches',
    measure: 'childRecords.closeMatches.total',
    // About 20% of rows in a class list are usually close matches
    above: { warning: 0.4, error: 0.6 }
  },
  {
    id: 'close-matches-name',
    measure: 'childRecords.closeMatches.fields.name',
    above: { warning: 0.25 }
  },
  {
    id: 'close-matches-dob',
    measure: 'childRecords.closeMatches.fields.dob',
    above: { warning: 0.1 }
  },
  {
    id: 'close-matches-gender',
    measure: 'childRecords.closeMatches.fields.gender',
    above: { warning: 0.1 }
  },
  {
    id: 'close-matches-address',
    measure: 'childRecords.closeMatches.fields.address',
    above: { warning: 0.25 }
  },
  {
    id: 'close-matches-nhs-number',
    measure: 'childRecords.closeMatches.fields.nhsNumber',
    above: { warning: 0.05 }
  },
  {
    id: 'close-matches-year-group',
    measure: 'childRecords.closeMatches.fields.yearGroup',
    above: { warning: 0.1 }
  },
  {
    id: 'close-matches-registration',
    measure: 'childRecords.closeMatches.fields.registration',
    above: { warning: 0.2 }
  },
  {
    id: 'school-moves-joining',
    measure: 'schoolMoves.joining',
    above: { warning: 0.2 },
    types: [UploadType.School]
  },
  {
    id: 'school-moves-leaving',
    measure: 'schoolMoves.leaving',
    above: { warning: 0.2 },
    types: [UploadType.School]
  },
  {
    id: 'school-moves',
    measure: 'schoolMoves.total',
    above: { warning: 0.2 },
    types: [UploadType.Cohort]
  }
]
