import { fakerEN_GB as faker } from '@faker-js/faker'

import schoolsData from '../datasets/schools.js'
import {
  Gender,
  UploadRecordMatch,
  UploadRecordOutcome,
  UploadType
} from '../enums.js'
import { UploadRecord } from '../models.js'

import { generateChildFirstName } from './name.js'
import { defaultUploadProfile } from './upload-profile.js'

/**
 * Get IDs of schools with patients, grouped by school phase
 * Home-educated children and children at unknown schools have no phase, so
 * are not included
 *
 * @param {Array<Patient>} patients - Patient records
 * @returns {Map<string, Array<string>>} School IDs, keyed by phase
 */
function getSchoolIdsByPhase(patients) {
  const schoolIdsByPhase = new Map()

  for (const school_id of new Set(patients.map(({ school_id }) => school_id))) {
    const phase = schoolsData.find(({ id }) => id === school_id)?.phase
    if (phase) {
      schoolIdsByPhase.set(phase, [
        ...(schoolIdsByPhase.get(phase) || []),
        school_id
      ])
    }
  }

  return schoolIdsByPhase
}

/**
 * Generate the file a user uploads
 *
 * Starting from the children who should be in the file (the upload’s
 * records), makes it out of date, as real files are, by as much as the
 * profile says:
 *
 * - Class lists: leaves out some pupils, and includes some pupils who Mavis
 *   records as attending another school, in the year groups uploaded for
 * - Child records: gives some children a different school (of the same
 *   phase, from schools that already have patients, so every school is in
 *   Mavis)
 *
 * School moves are then worked out from who is in the file. Only files that
 * passed validation and data checks are compared with records in Mavis.
 *
 * @param {Upload} upload - Upload
 * @param {Array<Patient>} patients - All patient records
 * @param {UploadProfile} [profile] - Mix of changes
 * @returns {Array<UploadRecord>} Records in the file
 */
export function generateUploadFile(
  upload,
  patients,
  profile = defaultUploadProfile
) {
  if (!upload.hasPassedChecks) {
    return upload.records
  }

  switch (upload.type) {
    case UploadType.School: {
      const yearGroups = (upload.yearGroups || []).map(Number)

      const leftOut = new Set(
        faker.helpers
          .arrayElements(upload.records, profile.file.leftOut)
          .map(({ patient_uuid }) => patient_uuid)
      )

      const fromOtherSchools = faker.helpers.arrayElements(
        patients.filter(
          (patient) =>
            patient.school_id !== upload.school_id &&
            yearGroups.includes(patient.yearGroup)
        ),
        profile.file.fromOtherSchools
      )

      return [
        ...upload.records.filter(
          ({ patient_uuid }) => !leftOut.has(patient_uuid)
        ),
        ...fromOtherSchools.map(
          ({ uuid }) => new UploadRecord({ patient_uuid: uuid }, upload.context)
        )
      ]
    }
    case UploadType.Cohort: {
      const patientsByUuid = new Map(
        patients.map((patient) => [patient.uuid, patient])
      )
      const schoolIdsByPhase = getSchoolIdsByPhase(patients)

      // Other schools a patient could move to
      const getOtherSchoolIds = (patient) => {
        for (const schoolIds of schoolIdsByPhase.values()) {
          if (schoolIds.includes(patient.school_id)) {
            return schoolIds.filter((id) => id !== patient.school_id)
          }
        }

        return []
      }

      const moving = new Set(
        faker.helpers.arrayElements(
          upload.records.filter(
            ({ patient_uuid }) =>
              getOtherSchoolIds(patientsByUuid.get(patient_uuid)).length > 0
          ),
          profile.file.differentSchool
        )
      )

      return upload.records.map((record) => {
        if (!moving.has(record)) {
          return record
        }

        const patient = patientsByUuid.get(record.patient_uuid)

        return new UploadRecord(
          {
            ...record,
            school_id: faker.helpers.arrayElement(getOtherSchoolIds(patient))
          },
          upload.context
        )
      })
    }
    default:
      return upload.records
  }
}

/**
 * Generate the value in a file for a field that differs from Mavis
 *
 * @param {string} field - Field
 * @param {Patient} patient - Patient record in Mavis
 * @returns {*} Value in the file
 */
function generateChangedValue(field, patient) {
  switch (field) {
    case 'firstName':
      return generateChildFirstName(patient.lastName, patient.gender)
    case 'dob': {
      const dob = new Date(patient.dob)
      dob.setFullYear(dob.getFullYear() - 2)
      return dob
    }
    case 'gender':
      return patient.gender === Gender.Female ? Gender.Male : Gender.Female
    case 'address':
      return {
        ...patient.address,
        postalCode: faker.location.zipCode({ format: 'CV## #??' })
      }
    case 'nhsn':
      return faker.helpers.replaceSymbols('999#######')
    case 'yearGroup':
      return patient.yearGroup + 1
    case 'registrationGroup':
      return `${patient.yearGroup}${faker.string.alpha({
        length: 2,
        casing: 'upper',
        exclude: ['A', 'E', 'I', 'O', 'U']
      })}`
    default:
      return undefined
  }
}

/**
 * Generate the values in a file that differ for a close match
 *
 * @param {Patient} patient - Patient record in Mavis
 * @param {UploadProfile['closeMatchFields']} closeMatchFields - Chance each
 *   field differs
 * @returns {object} Changed values, keyed by field
 */
function generateCloseMatchChanges(patient, closeMatchFields) {
  const fields = Object.keys(closeMatchFields)
  let changedFields = fields.filter((field) =>
    faker.datatype.boolean(closeMatchFields[field])
  )

  // A close match always differs in at least one field
  if (changedFields.length === 0) {
    changedFields = [faker.helpers.arrayElement(fields)]
  }

  return Object.fromEntries(
    changedFields.map((field) => [field, generateChangedValue(field, patient)])
  )
}

/**
 * Generate the values in a file that update a record without review
 * For example, new address lines for the same postcode.
 *
 * @param {Patient} patient - Patient record in Mavis
 * @returns {object} Changed values, keyed by field
 */
function generateUpdatedChanges(patient) {
  return {
    address: {
      ...patient.address,
      addressLine1: faker.location.streetAddress()
    }
  }
}

/**
 * Generate outcomes for records in an upload
 *
 * Each record in a file is compared with records in Mavis, and is either new,
 * unchanged, updated or a close match (with details that differ and need
 * reviewing). Records that match a record in Mavis were matched on NHS
 * number or on demographics. Separately, each record is matched with PDS.
 *
 * @param {Upload} upload - Upload
 * @param {Array<Patient>} patients - All patient records
 * @param {UploadProfile} [profile] - Mix of changes
 * @returns {Array<UploadRecord>} Records, with outcomes
 */
export function generateUploadRecordOutcomes(
  upload,
  patients,
  profile = defaultUploadProfile
) {
  const patientsByUuid = new Map(
    patients.map((patient) => [patient.uuid, patient])
  )
  const { newRate, closeMatchRate, updatedRate } = profile
  const outcomeWeights = [
    { value: UploadRecordOutcome.New, weight: newRate },
    { value: UploadRecordOutcome.CloseMatch, weight: closeMatchRate },
    { value: UploadRecordOutcome.Updated, weight: updatedRate },
    {
      value: UploadRecordOutcome.Unchanged,
      weight: Math.max(1 - newRate - closeMatchRate - updatedRate, 0)
    }
  ]

  return upload.records.map((record) => {
    const patient = patientsByUuid.get(record.patient_uuid)
    const hasNhsNumber = !patient.hasMissingNhsNumber

    // Leave out outcomes a profile rules out
    const outcome = faker.helpers.weightedArrayElement(
      outcomeWeights.filter(({ weight }) => weight > 0)
    )

    let matchedOn
    if (outcome !== UploadRecordOutcome.New) {
      matchedOn =
        hasNhsNumber && faker.datatype.boolean(profile.nhsNumberMatchRate)
          ? UploadRecordMatch.NhsNumber
          : UploadRecordMatch.Demographics
    }

    let changes = {}
    if (outcome === UploadRecordOutcome.CloseMatch) {
      changes = generateCloseMatchChanges(patient, profile.closeMatchFields)
    } else if (outcome === UploadRecordOutcome.Updated) {
      changes = generateUpdatedChanges(patient)
    }

    return new UploadRecord(
      {
        ...record,
        outcome,
        matchedOn,
        pdsMatch: hasNhsNumber && faker.datatype.boolean(profile.pdsMatchRate),
        changes
      },
      upload.context
    )
  })
}

/**
 * @import { Patient, Upload } from '../models.js'
 * @import { UploadProfile } from './upload-profile.js'
 */
