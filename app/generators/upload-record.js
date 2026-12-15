import { fakerEN_GB as faker } from '@faker-js/faker'

import { UploadType } from '../enums.js'
import { UploadRecord } from '../models.js'

/**
 * Generate year group changes for records in an upload
 *
 * Picks 10–40% of children in the upload, and records a year group in the
 * file a year above the one in Mavis. Only files that passed validation and
 * data checks are compared with records in Mavis, and vaccination records
 * don’t include year groups.
 *
 * @param {Upload} upload - Upload
 * @param {Array<Patient>} patients - All patient records
 * @returns {Array<UploadRecord>} Records, with year group changes
 */
export function generateUploadYearGroupChanges(upload, patients) {
  if (!upload.hasPassedChecks || upload.type === UploadType.Report) {
    return upload.records
  }

  const patientsByUuid = new Map(
    patients.map((patient) => [patient.uuid, patient])
  )
  const { records } = upload

  const changingRecords = new Set(
    faker.helpers.arrayElements(records, {
      min: Math.ceil(records.length * 0.1),
      max: Math.ceil(records.length * 0.4)
    })
  )

  return upload.records.map((record) => {
    if (!changingRecords.has(record)) {
      return record
    }

    const patient = patientsByUuid.get(record.patient_uuid)

    return new UploadRecord(
      {
        ...record,
        changes: { ...record.changes, yearGroup: patient.yearGroup + 1 }
      },
      upload.context
    )
  })
}

/**
 * @import { Patient, Upload } from '../models.js'
 */
