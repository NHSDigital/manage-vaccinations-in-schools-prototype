import _ from 'lodash'

/**
 * @typedef {object} UploadCount
 * @property {number} min - Fewest
 * @property {number} max - Most
 */

/**
 * @typedef {object} UploadProfile
 * @property {object} file - How out of date the file is
 * @property {UploadCount} file.leftOut - Class lists: pupils at the school
 *   who are left out of the file
 * @property {UploadCount} file.fromOtherSchools - Class lists: pupils Mavis
 *   records as attending other schools who are in the file
 * @property {UploadCount} file.differentSchool - Child records: children
 *   whose school in the file differs from Mavis
 * @property {number} newRate - Share of records not already in Mavis
 * @property {number} closeMatchRate - Share of records that match a record in
 *   Mavis, but with details that differ and need reviewing
 * @property {number} updatedRate - Share of records that match a record in
 *   Mavis, which approving the upload updates without needing review
 * @property {Record<string, number>} closeMatchFields - Chance each field
 *   differs in a close match (at least one always does)
 * @property {number} nhsNumberMatchRate - Chance a record that matches a
 *   record in Mavis was matched on NHS number, rather than on demographics
 * @property {number} pdsMatchRate - Chance a record with an NHS number
 *   matches a PDS record
 * @property {object} contacts - Changes to parent contacts
 * @property {UploadCount} contacts.added - Parents in the file who aren’t in
 *   Mavis
 * @property {UploadCount} contacts.updated - Parents in Mavis who the file
 *   adds a phone number or email address for
 */

/**
 * Default mix of changes an upload finds
 * Records that aren’t new, close matches or updated are unchanged. No parents
 * are added, as before records were stored per upload.
 *
 * @type {UploadProfile}
 */
export const defaultUploadProfile = {
  file: {
    leftOut: { min: 1, max: 5 },
    fromOtherSchools: { min: 1, max: 5 },
    differentSchool: { min: 3, max: 8 }
  },
  newRate: 0.5,
  closeMatchRate: 0.05,
  updatedRate: 0.1,
  closeMatchFields: {
    firstName: 0.2,
    dob: 0.3,
    gender: 0.1,
    address: 0.2,
    nhsn: 0.1,
    yearGroup: 0.3,
    registrationGroup: 0.2
  },
  nhsNumberMatchRate: 0.9,
  pdsMatchRate: 0.98,
  contacts: {
    added: { min: 0, max: 0 },
    updated: { min: 1, max: 5 }
  }
}

/**
 * Get a profile, with changes to the default profile
 * For example, `getUploadProfile({ closeMatchRate: 0.9 })`.
 *
 * @param {object} [changes] - Changes to the default profile
 * @returns {UploadProfile} Profile
 */
export function getUploadProfile(changes = {}) {
  return _.merge({}, defaultUploadProfile, changes)
}
