import { fakerEN_GB as faker } from '@faker-js/faker'

import nameVariants from '../datasets/name-variants.js'
import schoolsData from '../datasets/schools.js'
import {
  Gender,
  UploadRecordMatch,
  UploadRecordOutcome,
  UploadType
} from '../enums.js'
import { UploadRecord, getUnmatchedDemographics } from '../models.js'

import { generateChildFirstName, generateLastName } from './name.js'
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
 * passed validation are compared with records in Mavis.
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
 * Based on the import issues SAIS teams see (from an analysis of class lists
 * uploaded in November 2026): most are names or addresses.
 *
 * @param {string} field - Field
 * @param {Patient} patient - Patient record in Mavis
 * @returns {*} Value in the file
 */
function generateChangedValue(field, patient) {
  switch (field) {
    case 'firstName':
      return generateNameVariant(patient.firstName, patient)
    case 'lastName':
      return generateNameVariant(patient.lastName)
    case 'dob':
      return generateDobVariant(patient.dob)
    case 'gender':
      return patient.gender === Gender.Female ? Gender.Male : Gender.Female
    case 'address':
      return generateNewAddress(patient.address)
    case 'yearGroup':
      return patient.yearGroup + faker.helpers.arrayElement([-1, 1])
    case 'registrationGroup':
      return generateRegistrationGroupVariant(patient)
    default:
      return undefined
  }
}

/**
 * Swap two neighbouring letters, as in a typing mistake
 *
 * @param {string} value - Value
 * @returns {string} Value with two letters swapped
 */
function swapAdjacentLetters(value) {
  const letters = [...value]
  const positions = letters
    .map((_letter, index) => index)
    .filter(
      (index) =>
        index > 0 &&
        index < letters.length - 1 &&
        letters[index] !== letters[index + 1]
    )

  if (positions.length === 0) {
    return value
  }

  const index = faker.helpers.arrayElement(positions)
  ;[letters[index], letters[index + 1]] = [letters[index + 1], letters[index]]

  return letters.join('')
}

/**
 * Generate another way a name might be written
 *
 * Usually one name contains the other (true of about 80% of name changes
 * SAIS teams see): a middle name or second surname added, part of a
 * double-barrelled name left out, or a short form (Daniel, Dan). Otherwise
 * hyphens and apostrophes written differently, another spelling (Mohammed,
 * Muhammad), or a typo.
 *
 * @param {string} name - Name in Mavis
 * @param {Patient} [patient] - Patient record in Mavis (first names only, to
 *   add a middle name)
 * @returns {string} Name in the file
 */
function generateNameVariant(name, patient) {
  const parts = name.split(/[- ]/)
  const variants = nameVariants[name] || []
  const shortForms = variants.filter((variant) => name.startsWith(variant))
  const spellings = variants.filter((variant) => !name.startsWith(variant))

  const addedName = patient
    ? ` ${generateChildFirstName(patient.lastName, patient.gender)}`
    : `-${generateLastName()}`

  const options = [
    // One name contains the other
    { value: `${name}${addedName}`, weight: 3 },
    parts.length > 1 && { value: parts[0], weight: 3 },
    shortForms.length > 0 && {
      value: faker.helpers.arrayElement(shortForms),
      weight: 3
    },
    // Written differently
    name.includes('-') && { value: name.replace('-', ' '), weight: 2 },
    /[’']/.test(name) && { value: name.replace(/[’']/g, ''), weight: 2 },
    spellings.length > 0 && {
      value: faker.helpers.arrayElement(spellings),
      weight: 1
    },
    { value: swapAdjacentLetters(name), weight: 1 }
  ].filter(Boolean)

  return faker.helpers.weightedArrayElement(options)
}

/**
 * Generate a date of birth that differs as it might in a file
 * Day and month swapped (written in the US format), or a year out.
 *
 * @param {Date|string} value - Date of birth in Mavis
 * @returns {Date} Date of birth in the file
 */
function generateDobVariant(value) {
  const dob = new Date(value)
  const day = dob.getDate()
  const month = dob.getMonth() + 1

  if (day <= 12 && day !== month) {
    return new Date(dob.getFullYear(), day - 1, month)
  }

  dob.setFullYear(dob.getFullYear() + faker.helpers.arrayElement([-1, 1]))
  return dob
}

/**
 * Generate a new address, as if the child has moved
 * Only a different postcode needs reviewing: Mavis ignores how a postcode is
 * written, and updates address lines for the same postcode without review.
 *
 * @param {object} [address] - Address in Mavis
 * @returns {object} Address in the file
 */
function generateNewAddress(address = {}) {
  return {
    ...address,
    addressLine1: faker.location.streetAddress(),
    postalCode: faker.location.zipCode({ format: 'CV## #??' })
  }
}

/**
 * Words in street names, and how they’re often shortened
 */
const STREET_ABBREVIATIONS = {
  Avenue: 'Ave',
  Close: 'Cl',
  Court: 'Ct',
  Crescent: 'Cres',
  Drive: 'Dr',
  Gardens: 'Gdns',
  Lane: 'Ln',
  Place: 'Pl',
  Road: 'Rd',
  Street: 'St'
}

/**
 * Generate address lines for the same postcode, which Mavis updates without
 * review: a street type written in full or shortened (Street, St), or a
 * different first line
 *
 * @param {Record<string, string>} [address] - Address in Mavis
 * @returns {Record<string, string>} Address in the file
 */
function generateAddressLines(address = {}) {
  const line = address.addressLine1 || ''

  for (const [word, abbreviation] of Object.entries(STREET_ABBREVIATIONS)) {
    if (new RegExp(`\\b${word}\\b`).test(line)) {
      return { ...address, addressLine1: line.replace(word, abbreviation) }
    }

    if (new RegExp(`\\b${abbreviation}\\.?$`).test(line)) {
      return {
        ...address,
        addressLine1: line.replace(new RegExp(`${abbreviation}\\.?$`), word)
      }
    }
  }

  return { ...address, addressLine1: faker.location.streetAddress() }
}

/**
 * Generate a registration group that differs as it might in a file
 * Written differently (8 TX, 8/TX), or a different group. Mavis ignores
 * differences in case.
 *
 * @param {Patient} patient - Patient record in Mavis
 * @returns {string} Registration group in the file
 */
function generateRegistrationGroupVariant(patient) {
  const { registrationGroup, yearGroup } = patient
  const letters = faker.string.alpha({
    length: 2,
    casing: 'upper',
    exclude: ['A', 'E', 'I', 'O', 'U']
  })

  if (!registrationGroup) {
    return `${yearGroup}${letters}`
  }

  const group = registrationGroup.replace(/^\d+/, '')

  return faker.helpers.arrayElement([
    `${yearGroup} ${group}`,
    `${yearGroup}/${group}`,
    `${yearGroup}${letters}`
  ])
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
    address: generateAddressLines(patient.address)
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

      // A twin matched to their sibling, with a different first name (and
      // sometimes gender), so both records should be kept
      if (
        matchedOn === UploadRecordMatch.Demographics &&
        faker.datatype.boolean(profile.twinRate)
      ) {
        const gender = faker.helpers.arrayElement([Gender.Female, Gender.Male])
        changes = {
          firstName: generateChildFirstName(patient.lastName, gender),
          ...(gender !== patient.gender && { gender })
        }
      }

      // As in Mavis, a record matched on its demographics can only differ in
      // one of its first name, last name, date of birth and postcode
      const unmatched = getUnmatchedDemographics(patient, changes)
      if (
        matchedOn === UploadRecordMatch.Demographics &&
        unmatched.length > 1
      ) {
        const kept = faker.helpers.arrayElement(unmatched)
        for (const key of unmatched.filter((key) => key !== kept)) {
          delete changes[key === 'postcode' ? 'address' : key]
        }
      }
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
