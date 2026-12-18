import {
  UploadFormat,
  UploadOutcome,
  UploadRecordResolution,
  UploadType
} from '../enums.js'
import { generateUploadContactChanges } from '../generators/contact-relationship.js'
import { generateUploadMoves } from '../generators/move.js'
import { defaultUploadProfile } from '../generators/upload-profile.js'
import {
  generateUploadFile,
  generateUploadRecordOutcomes
} from '../generators/upload-record.js'
import { Patient, Upload, UploadRecord } from '../models.js'

import { createMoves, deleteUploadMoves } from './moves.js'

/**
 * Get outcome of processing a file uploaded in the prototype
 *
 * Prototype scenario: choosing ‘None of the above’ (Mavis CSV) as the format
 * means the file was in the wrong format. Only school admins are asked for a
 * format. A corrected file always passes.
 *
 * @param {Upload} upload - Upload
 * @param {boolean} [isCorrection] - File replaces an earlier one
 * @returns {UploadOutcome} Upload outcome
 */
export function getUploadOutcome(upload, isCorrection) {
  if (!isCorrection && upload.format === UploadFormat.Mavis) {
    return UploadOutcome.WrongFormat
  }

  return UploadOutcome.Valid
}

/**
 * Select patients a file of this type would contain
 * Children past the commissionable year groups are not included.
 *
 * @param {Upload} upload - Upload
 * @param {Array<Patient>} patients - All patients
 * @returns {Array<Patient>} Selected patients
 */
export function getUploadPatients(upload, patients) {
  const eligiblePatients = patients.filter(
    (patient) => !patient.isPastSchoolYearGroups
  )

  switch (upload.type) {
    case UploadType.School:
      // Pupils at the school in the chosen year groups
      return eligiblePatients.filter(
        (patient) =>
          upload.school_id === patient.school_id &&
          upload.yearGroups.map(Number).includes(patient.yearGroup)
      )
    case UploadType.Report:
      // Patients with vaccination records
      return eligiblePatients.filter(
        (patient) => patient.vaccinations.length > 0
      )
    default:
      return eligiblePatients
  }
}

/**
 * Generate validation errors for a file
 *
 * A file in the wrong format has errors on every row; an invalid file has
 * errors on a few rows. Other files have none.
 *
 * @param {UploadOutcome} outcome - Outcome of processing the file
 * @param {Array<Patient>} [patients] - Patients in the file
 * @returns {object} Validation errors, keyed by row number
 */
export function getUploadValidations(outcome, patients) {
  switch (outcome) {
    case UploadOutcome.WrongFormat: {
      const validations = {}

      for (const [i, patient] of patients.entries()) {
        validations[i + 1] = {
          CHILD_FIRST_NAME: 'is required but missing',
          CHILD_DOB: `‘${patient.firstName}’ should be formatted as YYYY-MM-DD`,
          CHILD_POSTCODE: `‘${patient.address.addressLine1}’ should be a postcode, like SW1A 1AA`
        }
      }

      return validations
    }
    case UploadOutcome.Invalid:
      return {
        3: {
          CHILD_FIRST_NAME: 'is required but missing',
          CHILD_POSTCODE:
            '‘24 High Street’ should be a postcode, like SW1A 1AA',
          CHILD_NHS_NUMBER:
            '‘QQ 12 34 56 A’ should be a valid NHS number, like 485 777 3456'
        },
        8: {
          CHILD_DOB: '‘Simon’ should be formatted as YYYY-MM-DD'
        }
      }
    default:
      return {}
  }
}

/**
 * Get validation errors for rows with the same child as another row
 *
 * As in Mavis, a file can’t include the same child more than once. Rows with
 * the same NHS number fail validation. Rows without an NHS number are found
 * once the file is matched with records in Mavis, when they match the same
 * child. These errors are for the whole row, rather than a column, so have
 * an empty key.
 *
 * @param {Upload} upload - Upload
 * @returns {object} Validation errors, keyed by row number
 */
export function getDuplicateRowValidations(upload) {
  const rowsByPatient = new Map()
  for (const [index, { patient_uuid }] of upload.records.entries()) {
    rowsByPatient.set(patient_uuid, [
      ...(rowsByPatient.get(patient_uuid) || []),
      index + 1
    ])
  }

  const validations = {}
  for (const [patient_uuid, rows] of rowsByPatient) {
    if (rows.length < 2) {
      continue
    }

    const patient = Patient.findOne(patient_uuid, upload.context)

    for (const row of rows) {
      const otherRows = rows
        .filter((otherRow) => otherRow !== row)
        .map(String)
      const list = new Intl.ListFormat('en-GB').format(otherRows)
      const rowsText = `${otherRows.length === 1 ? 'row' : 'rows'} ${list}`

      validations[row] = patient?.hasMissingNhsNumber
        ? {
            '': `The record on this row appears to be a duplicate of ${rowsText}.`
          }
        : {
            CHILD_NHS_NUMBER:
              'The same NHS number appears multiple times in this file.'
          }
    }
  }

  return validations
}

/**
 * Generate what an upload would change in Mavis
 *
 * Replaces any changes found in a previous file. A file that includes the
 * same child more than once is invalid. Only files that passed validation
 * are compared with records in Mavis. Vaccination records, and
 * files that fail a check (too few records matched to PDS), only include
 * whether each record is new or matches a record in Mavis. Otherwise, finds:
 *
 * - outcomes for each record (new, unchanged, updated or a close match)
 * - school moves, worked out from who is in the file
 * - changes to parent contacts
 *
 * The profile sets how many of each change are found.
 *
 * @param {Upload} upload - Upload
 * @param {object} context - Context
 * @param {UploadProfile} [profile] - Mix of changes
 * @returns {Array<Move>} School moves reported by the upload
 */
export function generateUploadChanges(
  upload,
  context,
  profile = defaultUploadProfile
) {
  const patients = Patient.findAll(context)

  deleteUploadMoves(upload.id, context)
  upload.contactChanges = {}
  upload.newContactRelationships = []
  upload.archivedContactRelationship_uuids = []
  upload.validations = {
    ...upload.validations,
    ...getDuplicateRowValidations(upload)
  }

  if (!upload.hasPassedChecks) {
    return []
  }

  upload.records = generateUploadRecordOutcomes(upload, patients, profile)

  if (upload.type === UploadType.Report || upload.failedCheck) {
    return []
  }

  const { added, updated, archived } = generateUploadContactChanges(
    upload,
    patients,
    profile
  )
  upload.contactChanges = updated
  upload.newContactRelationships = added
  upload.archivedContactRelationship_uuids = archived

  return createMoves(generateUploadMoves(upload, patients), context)
}

/**
 * Process an uploaded file
 *
 * Simulates what Mavis does with a file: finds the patients in it, checks it
 * for errors and, if it passes, finds what it would change in Mavis.
 *
 * @param {Upload} upload - Upload (must have been uploaded)
 * @param {UploadOutcome} uploadOutcome - Outcome of processing the file
 * @param {object} context - Context
 * @param {UploadProfile} [profile] - Mix of changes
 * @returns {Upload} Processed upload
 */
export function processUpload(
  upload,
  uploadOutcome,
  context,
  profile = defaultUploadProfile
) {
  const patients = getUploadPatients(upload, Patient.findAll(context))

  upload.records = patients.map(
    ({ uuid }) => new UploadRecord({ patient_uuid: uuid }, context)
  )
  upload.validations = getUploadValidations(uploadOutcome, patients)
  upload.records = generateUploadFile(
    upload,
    Patient.findAll(context),
    profile
  )

  generateUploadChanges(upload, context, profile)

  return upload
}


/**
 * Resolve a close match in an approved upload
 *
 * - Accepted: the values in the file replace those in the child’s record.
 *   The values they replace are kept with the record in the upload, to show
 *   what changed.
 * - Rejected: the child’s record is kept as it is
 * - KeptBoth: a new record is added, with the values in the file
 *
 * @param {Upload} upload - Upload
 * @param {UploadRecord} record - Record in the file
 * @param {UploadRecordResolution} resolution - Resolution
 * @param {object} context - Context
 */
export function resolveUploadRecord(upload, record, resolution, context) {
  const { patient } = record
  const { yearGroup, ...values } = record.changes

  // Year groups are stored as the child’s academic year group
  const updates = {
    ...values,
    ...(yearGroup !== undefined && { academicYearGroup: yearGroup })
  }

  let { patient_uuid } = record
  let previous

  if (resolution === UploadRecordResolution.Accepted) {
    previous = Object.fromEntries(
      Object.keys(record.changes).map((key) => [key, patient[key]])
    )
    Patient.update(patient.uuid, updates, context)
  }

  if (resolution === UploadRecordResolution.KeptBoth) {
    const newPatient = Patient.create(
      {
        firstName: patient.firstName,
        lastName: patient.lastName,
        dob: patient.dob,
        gender: patient.gender,
        address: patient.address,
        school_id: patient.school_id,
        registrationGroup: patient.registrationGroup,
        ...updates
      },
      context
    )
    patient_uuid = newPatient.uuid
  }

  Upload.update(
    upload.id,
    {
      records: upload.records.map((item) => ({
        ...item.toJSON(),
        ...(item.patient_uuid === record.patient_uuid && {
          resolution,
          previous,
          patient_uuid
        })
      }))
    },
    context
  )
}

/**
 * @import { UploadProfile } from '../generators/upload-profile.js'
 * @import { Move } from '../models.js'
 */
