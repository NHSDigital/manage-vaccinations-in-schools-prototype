import { fakerEN_GB as faker } from '@faker-js/faker'

import clinicsData from '../datasets/clinics.js'
import { Adjustment, Gender, Impairment } from '../enums.js'
import { Child } from '../models.js'
import { getCurrentAcademicYear, getYearGroup } from '../utils/date.js'

import { generateChildFirstName, generateLastName } from './name.js'

/**
 * Generate fake child
 *
 * @param {Array<School>} schools - Schools
 * @returns {Child} Child
 */
export function generateChild(schools) {
  // Gender
  const gender = faker.helpers.weightedArrayElement([
    { value: Gender.Male, weight: 50 },
    { value: Gender.Female, weight: 50 },
    { value: Gender.NotKnown, weight: 1 },
    { value: Gender.NotSpecified, weight: 1 }
  ])

  // Impairments
  let impairments
  if (faker.datatype.boolean(0.2)) {
    impairments = [
      faker.helpers.weightedArrayElement([
        { value: Impairment.Vision, weight: 1 },
        { value: Impairment.Hearing, weight: 2 },
        { value: Impairment.Mobility, weight: 1 },
        { value: Impairment.Memory, weight: 1 },
        { value: Impairment.MentalHealth, weight: 3 },
        { value: Impairment.Communicative, weight: 4 }
      ])
    ]
  } else {
    impairments = [Impairment.None]
  }

  let impairmentsOther
  if (impairments?.includes(Impairment.Other)) {
    impairmentsOther =
      'My child has a chronic illness and requires ongoing medical treatment.'
  }

  // Adjustments
  let adjustments
  if (faker.datatype.boolean(0.2)) {
    adjustments = [
      faker.helpers.weightedArrayElement([
        { value: Adjustment.Distraction, weight: 2 },
        { value: Adjustment.ExtendedAppointment, weight: 1 },
        { value: Adjustment.FirstAppointment, weight: 3 },
        { value: Adjustment.LastAppointment, weight: 3 },
        { value: Adjustment.Privacy, weight: 3 },
        { value: Adjustment.HomeVisit, weight: 2 }
      ])
    ]
  } else {
    adjustments = [Adjustment.None]
  }

  if (impairments?.includes(Impairment.Vision)) {
    adjustments = [Adjustment.AssistanceAnimal]
  }

  // Name
  const lastName = generateLastName()
  const firstName = generateChildFirstName(lastName, gender)

  let preferredFirstName
  if (firstName.startsWith('Al')) {
    preferredFirstName = 'Ali'
  }
  if (firstName.startsWith('Em')) {
    preferredFirstName = 'Em'
  }
  if (firstName.startsWith('Isa')) {
    preferredFirstName = 'Izzy'
  }

  // Date of birth and school
  const primarySchools = Object.values(schools)
    .filter(({ isOpen }) => isOpen)
    .filter(({ phase }) => phase === 'Primary')
  const secondarySchools = Object.values(schools)
    .filter(({ isOpen }) => isOpen)
    .filter(({ phase }) => phase === 'Secondary')

  // Only pick a phase that the given schools can actually satisfy - `schools` may be scoped
  // down to a single school (e.g. by a scenario), which won't always cover both phases
  const availablePhases = [
    ...(primarySchools.length ? ['Primary'] : []),
    ...(secondarySchools.length ? ['Secondary'] : [])
  ]
  const phase = faker.helpers.arrayElement(availablePhases)
  let dob, school_id
  if (phase === 'Primary') {
    const school = faker.helpers.arrayElement(primarySchools)

    // Primary: Reception (age 4) to Year 6 (age 10), plus nursery year groups
    // (ages 2 and 3) if the school has them
    const youngestYearGroup = Math.min(0, ...(school.yearGroups || []))
    const yearGroup = faker.number.int({ min: youngestYearGroup, max: 6 })
    const ageOnCutOff = yearGroup + 4

    // Calculate birth year
    const birthYear = getCurrentAcademicYear() - ageOnCutOff

    // Born between 1 September (previous year) and 31 August
    dob = faker.date.between({
      from: new Date(birthYear - 1, 8, 1), // 1 September previous year
      to: new Date(birthYear, 7, 31) // 31 August birth year
    })

    school_id = school.id
  } else {
    const school = faker.helpers.arrayElement(secondarySchools)

    let ageOnCutOff
    if (school.isSen) {
      // SEN schools can teach up to Year 15 (age 19), so spread their children
      // evenly across all their year groups
      const oldestYearGroup = Math.max(...school.yearGroups)
      ageOnCutOff = faker.number.int({ min: 11, max: oldestYearGroup + 4 })
    } else {
      // Children generally receive adolescent vaccinations when younger
      // Note: This means flu cohorts will skew more towards younger children
      ageOnCutOff = faker.helpers.weightedArrayElement([
        { value: 11, weight: 20 },
        { value: 12, weight: 10 },
        { value: 13, weight: 5 },
        { value: 14, weight: 2 },
        { value: 15, weight: 1 }
        // { value: 16, weight: 1 }
      ])
    }

    // Calculate birth year
    const birthYear = getCurrentAcademicYear() - ageOnCutOff

    // Born between 1 September (previous year) and 31 August
    dob = faker.date.between({
      from: new Date(birthYear - 1, 8, 1), // 1 September previous year
      to: new Date(birthYear, 7, 31) // 31 August birth year
    })

    school_id = school.id
  }

  // Add examples of children who are home-educated or at an unknown school
  if (faker.datatype.boolean(0.01)) {
    school_id = faker.helpers.arrayElement(['888888', '999999'])
  }

  // // Add examples of children in post-16 education
  // if (faker.datatype.boolean(0.0025)) {
  //   dob = faker.date.birthdate({ min: 17, max: 18, mode: 'age' })
  //   school_id = '888888'
  // }

  // Add examples of children who have aged out (over 18)
  if (faker.datatype.boolean(0.1)) {
    dob = faker.date.birthdate({ min: 19, max: 21, mode: 'age' })
  }

  // GP surgery
  let gpSurgery
  if (faker.datatype.boolean(0.8)) {
    const gpSurgeryNames = clinicsData.map((surgery) => surgery.name)
    gpSurgery = faker.helpers.arrayElement(gpSurgeryNames)
  }

  // Registration group
  let registrationGroup
  // Nursery classes don’t have registration groups
  const hasRegistrationGroup =
    school_id.startsWith('13') && getYearGroup(dob) >= 0
  if (hasRegistrationGroup) {
    const yearGroup = getYearGroup(dob)
    const registrationLetter = faker.string.alpha({
      length: 2,
      casing: 'upper',
      exclude: ['A', 'E', 'I', 'O', 'U']
    })

    registrationGroup = `${yearGroup}${registrationLetter}`
  }

  return new Child({
    firstName,
    preferredFirstName,
    lastName,
    dob,
    gender,
    adjustments,
    impairments,
    impairmentsOther,
    isImmunocompromised: faker.datatype.boolean(0.1),
    isClinicallyAtRiskForFlu: faker.datatype.boolean(0.05),
    address: {
      addressLine1: faker.location.streetAddress(),
      addressLevel1: faker.location.city(),
      postalCode: faker.location.zipCode({ format: 'CV## #??' })
    },
    gpSurgery,
    registrationGroup,
    school_id
  })
}

/**
 * @import { School } from '../models.js'
 */
