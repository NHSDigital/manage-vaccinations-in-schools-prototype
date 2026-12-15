/**
 * @typedef {object} UploadProfile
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
 */

/**
 * Default mix of changes an upload finds
 * Records that aren’t new, close matches or updated are unchanged.
 *
 * @type {UploadProfile}
 */
export const defaultUploadProfile = {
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
  pdsMatchRate: 0.98
}
