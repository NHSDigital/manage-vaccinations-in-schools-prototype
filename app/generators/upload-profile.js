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
 * @property {boolean} file.parentDetails - File includes parents’ details
 * @property {number} newRate - Share of records not already in Mavis
 * @property {number} closeMatchRate - Share of records that match a record in
 *   Mavis, but with details that differ and need reviewing
 * @property {number} updatedRate - Share of records that match a record in
 *   Mavis, which approving the upload updates without needing review
 * @property {Record<string, number>} closeMatchFields - Chance each field
 *   differs in a close match (at least one always does)
 * @property {number} twinRate - Chance a close match matched on demographics
 *   is a twin, matched to their sibling
 * @property {number} nhsNumberMatchRate - Chance a record that matches a
 *   record in Mavis was matched on NHS number, rather than on demographics
 * @property {number} pdsMatchRate - Chance a record with an NHS number
 *   matches a PDS record
 * @property {object} contacts - Changes to parent contacts
 * @property {UploadCount} contacts.added - Parents in the file who aren’t in
 *   Mavis
 * @property {UploadCount} contacts.updated - Parents in Mavis who the file
 *   adds a phone number or email address for
 * @property {UploadCount} contacts.archived - Parents in Mavis who aren’t on
 *   their child’s row, so approving the upload archives them
 */

/**
 * Default mix of changes an upload finds
 * Records that aren’t new, close matches or updated are unchanged. A few
 * children already in Mavis have a parent in the file who isn’t, and a few
 * have a parent in Mavis who isn’t in the file.
 *
 * Based on class lists uploaded in November 2026: about 20% of rows were close
 * matches, mostly differing in names or addresses. A file can’t differ in
 * NHS number: records are only matched on demographics to records without
 * one.
 *
 * @type {UploadProfile}
 */
export const defaultUploadProfile = {
  file: {
    leftOut: { min: 1, max: 5 },
    fromOtherSchools: { min: 1, max: 5 },
    differentSchool: { min: 3, max: 8 },
    parentDetails: true
  },
  newRate: 0.05,
  closeMatchRate: 0.2,
  updatedRate: 0.1,
  closeMatchFields: {
    firstName: 0.4,
    lastName: 0.2,
    dob: 0.05,
    gender: 0.03,
    address: 0.4,
    yearGroup: 0.05,
    registrationGroup: 0.15
  },
  twinRate: 0.1,
  nhsNumberMatchRate: 0.9,
  pdsMatchRate: 0.98,
  contacts: {
    added: { min: 1, max: 3 },
    updated: { min: 1, max: 5 },
    archived: { min: 1, max: 3 }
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
