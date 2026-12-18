import { fakerEN_GB as faker } from '@faker-js/faker'

import {
  AcademicYear,
  ContactSource,
  ContactType,
  NotifyEmailStatus,
  NotifySmsStatus,
  RelationshipType,
  UploadType
} from '../enums.js'
import { ContactRelationship } from '../models.js'
import { today } from '../utils/date.js'

import { generateLastName, generateParentFirstName } from './name.js'
import { defaultUploadProfile } from './upload-profile.js'

/**
 * Generate an email address based on a person’s name
 *
 * @param {string} firstName - First name
 * @param {string} lastName - Last name
 * @returns {string} Email address
 */
function generateEmailAddress(firstName, lastName) {
  // Apostrophes (e.g. O’Brien) would turn into odd characters in the address
  return faker.internet
    .email({ firstName, lastName: lastName.replace(/[’']/g, '') })
    .toLowerCase()
}

/**
 * Generate a UK mobile phone number
 *
 * @returns {string} Phone number
 */
function generatePhoneNumber() {
  return '077## 9#####'.replace(/#+/g, (m) => faker.string.numeric(m.length))
}

/**
 * Generate fake contact
 *
 * @param {Child|Patient} patient - Child
 * @param {boolean} [isMum] - Contact is child’s mother
 * @param {object} [overrides] - Choices to make instead of leaving them to chance
 * @param {boolean} [overrides.isEmailDelivered] - Contact has an email address
 *   that messages are delivered to
 * @param {Array<ContactSource>} [overrides.sources] - Where the contact’s
 *   phone number and email address came from (by default, the child’s cohort
 *   or class list records)
 * @param {Date} [overrides.createdAt] - When the phone number and email
 *   address were given
 * @returns {ContactRelationship} Contact
 */
export function generateContactRelationship(patient, isMum, overrides = {}) {
  // Relationship
  const relationship = isMum
    ? RelationshipType.Mum
    : faker.helpers.weightedArrayElement([
        { value: RelationshipType.Dad, weight: 4 },
        { value: RelationshipType.Guardian, weight: 1 },
        { value: RelationshipType.Fosterer, weight: 1 },
        { value: RelationshipType.Other, weight: 1 }
      ])

  // Name
  let firstName
  let lastName
  switch (relationship) {
    case RelationshipType.Mum:
      lastName = patient.lastName
      firstName = generateParentFirstName(lastName, 'Female')
      break
    case RelationshipType.Dad:
      lastName = patient.lastName
      firstName = generateParentFirstName(lastName, 'Male')
      break
    default:
      lastName = generateLastName()
      firstName = generateParentFirstName(
        lastName,
        faker.helpers.arrayElement(['Female', 'Male'])
      )
  }

  // Contact details
  const tel = faker.helpers.maybe(generatePhoneNumber, { probability: 0.6 })

  const smsStatus = faker.helpers.weightedArrayElement([
    { value: NotifySmsStatus.Delivered, weight: 100 },
    { value: NotifySmsStatus.Permanent, weight: 10 },
    { value: NotifySmsStatus.Temporary, weight: 5 },
    { value: NotifySmsStatus.Technical, weight: 1 }
  ])

  const emailAddress = generateEmailAddress(firstName, lastName)
  const email = overrides.isEmailDelivered
    ? emailAddress
    : faker.helpers.maybe(() => emailAddress, { probability: 0.8 })
  const emailStatus = overrides.isEmailDelivered
    ? NotifyEmailStatus.Delivered
    : faker.helpers.weightedArrayElement([
        { value: NotifyEmailStatus.Delivered, weight: 100 },
        { value: NotifyEmailStatus.Permanent, weight: 10 },
        { value: NotifyEmailStatus.Temporary, weight: 5 },
        { value: NotifyEmailStatus.Technical, weight: 1 }
      ])

  // Where the contact details came from, and when
  const sources =
    overrides.sources ||
    faker.helpers.weightedArrayElement([
      { value: [ContactSource.Cohort], weight: 6 },
      { value: [ContactSource.ClassList], weight: 3 },
      {
        value: [ContactSource.Cohort, ContactSource.ClassList],
        weight: 1
      }
    ])
  // Records were added to Mavis before the first academic year it has data for
  const firstAcademicYearStartsAt = new Date(
    Math.min(...Object.keys(AcademicYear).map(Number)),
    8,
    1
  )
  const createdAt =
    overrides.createdAt ||
    faker.date.past({ years: 2, refDate: firstAcademicYearStartsAt })
  const updatedAt =
    sources.length > 1
      ? faker.date.between({ from: createdAt, to: firstAcademicYearStartsAt })
      : undefined

  const contacts = []
  if (tel) {
    contacts.push({
      createdAt,
      updatedAt,
      type: ContactType.Phone,
      value: tel,
      status: smsStatus,
      sources
    })
  }
  if (email) {
    contacts.push({
      createdAt,
      updatedAt,
      type: ContactType.Email,
      value: email,
      status: emailStatus,
      sources
    })
  }

  // Sometimes keep an older phone number or email address that has since
  // been archived, because messages to it couldn’t be delivered
  if (!overrides.sources && faker.datatype.boolean(0.15)) {
    const isPhone = faker.datatype.boolean(0.5)

    contacts.unshift({
      createdAt: faker.date.past({ years: 3, refDate: createdAt }),
      type: isPhone ? ContactType.Phone : ContactType.Email,
      value: isPhone
        ? generatePhoneNumber()
        : generateEmailAddress(firstName, generateLastName()),
      status: isPhone ? NotifySmsStatus.Permanent : NotifyEmailStatus.Permanent,
      sources: [faker.helpers.arrayElement(sources)],
      archivedAt: faker.date.between({ from: createdAt, to: today() })
    })
  }

  return new ContactRelationship({
    fullName: `${firstName} ${lastName}`,
    relationship,
    ...(relationship === RelationshipType.Other && {
      relationshipOther: 'Grandparent'
    }),
    contacts,
    patient_uuid: patient.uuid
  })
}

/**
 * Generate the communication needs a parent gives in a consent response or
 * clinic booking
 *
 * @param {ContactRelationship} contactRelationship - Contact responding
 * @returns {object} Whether they have communication needs, and what they are
 */
export function generateCommunicationNeeds(contactRelationship) {
  const hasCommunicationNeeds = faker.datatype.boolean(0.2)
  if (!hasCommunicationNeeds) {
    return { hasCommunicationNeeds }
  }

  // Parents saying they have communication needs always say what they are
  // (the service wouldn’t let them continue without doing so)
  const communicationNeeds = faker.helpers.arrayElement([
    ...(contactRelationship?.tel
      ? [
          'I sometimes have difficulty hearing phone calls, so it’s best to send me a text message.',
          'I have dyslexia, so I find it easier to talk things through on the phone than read long emails.'
        ]
      : []),
    'English is not my first language. I’d like to speak to someone with an interpreter who speaks Polish.',
    'I’m partially sighted, so please send any letters in large print.',
    'Please use plain English when writing to me, as I find medical terms hard to follow.'
  ])

  return { hasCommunicationNeeds, communicationNeeds }
}

/**
 * Generate the contact preferences a parent gives in a consent response
 *
 * @param {ContactRelationship} contactRelationship - Contact
 * @returns {object} Whether they can get text messages
 */
export function generateContactRelationshipPreferences(contactRelationship) {
  const hasPhone = contactRelationship.hasPhoneNumber

  return {
    ...(hasPhone && { canSms: faker.datatype.boolean(0.5) })
  }
}

/**
 * Generate the details a parent gives about themselves when responding to a
 * request for consent, or booking a clinic appointment
 *
 * These are the contact’s current phone numbers and email addresses, and
 * their text message preference (the same as any they’ve given before).
 * Communication needs are given with the response or booking itself
 *
 * @param {ContactRelationship} contactRelationship - Contact responding
 * @param {object} options - Options
 * @param {Date} options.createdAt - When they responded
 * @param {ContactSource} options.source - How they responded
 * @returns {ContactRelationship} Details given in the response
 */
export function generateRespondentDetails(
  contactRelationship,
  { createdAt, source }
) {
  // The text message preference defaults to ‘No’, so use whether the contact
  // has responded before to tell if they’ve given one
  const hasResponded = contactRelationship.contacts.some(
    (contact) => contact.isFromResponse
  )
  const preferences = hasResponded
    ? { canSms: contactRelationship.canSms }
    : generateContactRelationshipPreferences(contactRelationship)

  return new ContactRelationship({
    uuid: contactRelationship.uuid,
    fullName: contactRelationship.fullName,
    relationship: contactRelationship.relationship,
    relationshipOther: contactRelationship.relationshipOther,
    hasParentalResponsibility: contactRelationship.hasParentalResponsibility,
    contacts: contactRelationship.activeContacts.map(
      ({ type, value, status }) => ({
        createdAt,
        type,
        value,
        status,
        sources: [source]
      })
    ),
    ...preferences,
    patient_uuid: contactRelationship.patient_uuid
  })
}

/**
 * Generate a variation of an existing contact, as if the same person has given
 * slightly different details, e.g. a mum who has remarried and changed her
 * surname, or has a new phone number
 *
 * @param {ContactRelationship} contactRelationship - Contact on the child’s record
 * @returns {ContactRelationship} Contact with some details changed
 */
export function generateContactRelationshipVariation(contactRelationship) {
  const [firstName, ...otherNames] = contactRelationship.fullName.split(' ')
  let lastName = otherNames.join(' ')

  // Copy the contact points the parent still uses. They’re given in a consent
  // response, so `addReplyDetailsToContactRelationship` adds their source
  const contacts = contactRelationship.activeContacts.map(
    ({ type, value, status }) => ({ type, value, status })
  )
  const hasPhone = contactRelationship.hasPhoneNumber
  const hasEmail = !!contactRelationship.firstActiveContact(ContactType.Email)
  const replaceValue = (type, value) => {
    const contact = contacts.find((point) => point.type === type)
    if (contact) {
      contact.value = value
      contact.status =
        type === ContactType.Email
          ? NotifyEmailStatus.Delivered
          : NotifySmsStatus.Delivered
    }
  }

  // Only vary details the contact already has, so they can still be reached
  const change = faker.helpers.weightedArrayElement([
    { value: 'surname', weight: 3 },
    ...(hasPhone ? [{ value: 'tel', weight: 1 }] : []),
    ...(hasEmail ? [{ value: 'email', weight: 1 }] : [])
  ])

  switch (change) {
    case 'surname': {
      const newLastName = generateLastName()
      lastName = faker.datatype.boolean(0.3)
        ? `${lastName}-${newLastName}`
        : newLastName

      // Email addresses are based on names, so a new surname means a new address
      replaceValue(ContactType.Email, generateEmailAddress(firstName, lastName))
      break
    }
    case 'tel':
      replaceValue(ContactType.Phone, generatePhoneNumber())
      break
    case 'email':
      replaceValue(ContactType.Email, generateEmailAddress(firstName, lastName))
      break
  }

  return new ContactRelationship({
    fullName: `${firstName} ${lastName}`,
    relationship: contactRelationship.relationship,
    relationshipOther: contactRelationship.relationshipOther,
    contacts,
    patient_uuid: contactRelationship.patient_uuid
  })
}

/**
 * @typedef {object} UploadContactChanges
 * @property {Array<ContactRelationship>} added - Parents not in Mavis
 * @property {Record<string, Array<object>>} updated - New contact points for
 *   parents in Mavis, keyed by contact UUID
 * @property {Array<string>} archived - UUIDs of parents in Mavis who aren’t
 *   in the file
 */

/**
 * Generate changes to parent contacts found in an upload
 *
 * Picks parents whose phone number or email address the file changes,
 * children with fewer than 2 parents who the file adds a parent for, and
 * parents who aren’t on their child’s row. How many of each comes from the
 * profile.
 *
 * As in Mavis, approving an upload archives any parent who isn’t on their
 * child’s row. So a class list without parents’ details archives every
 * parent of the children in it, but a file of child records without them
 * archives none.
 *
 * @param {Upload} upload - Upload
 * @param {Array<Patient>} patients - All patients
 * @param {UploadProfile} [profile] - Mix of changes
 * @returns {UploadContactChanges} Changes to parent contacts
 */
export function generateUploadContactChanges(
  upload,
  patients,
  profile = defaultUploadProfile
) {
  // Every parent of a new record is new to Mavis, so only children already in
  // Mavis can have parents added, updated or archived
  const inUpload = new Set(
    upload.records
      .filter((record) => !record.isNew)
      .map(({ patient_uuid }) => patient_uuid)
  )
  const uploadPatients = patients.filter(
    (patient) => inUpload.has(patient.uuid) && !patient.isSensitive
  )

  // Parents in Mavis who are still contacts for the child
  const getParents = (patient) =>
    patient.contactRelationships.filter(
      ({ uuid, activeContacts }) =>
        patient.contactRelationship_uuids.includes(uuid) &&
        activeContacts.length > 0
    )

  if (!profile.file.parentDetails) {
    return {
      added: [],
      updated: {},
      archived:
        upload.type === UploadType.School
          ? uploadPatients.flatMap(getParents).map(({ uuid }) => uuid)
          : []
    }
  }

  // Parents in Mavis whose phone number or email address differs in the file.
  // As in Mavis, the file’s value replaces the one in Mavis, or is added if
  // Mavis doesn’t have one.
  const contactRelationships = uploadPatients.flatMap((patient) =>
    patient.contactRelationships.filter(({ uuid }) =>
      patient.contactRelationship_uuids.includes(uuid)
    )
  )

  const updated = {}
  for (const contactRelationship of faker.helpers.arrayElements(
    contactRelationships,
    profile.contacts.updated
  )) {
    const [firstName, ...lastNames] = contactRelationship.fullName.split(' ')
    const types = faker.helpers.arrayElements(
      [ContactType.Phone, ContactType.Email],
      { min: 1, max: 2 }
    )

    updated[contactRelationship.uuid] = types.map((type) => ({
      type,
      value:
        type === ContactType.Phone
          ? generatePhoneNumber()
          : generateEmailAddress(firstName, lastNames.join(' '))
    }))
  }

  // Parents in the file who aren’t in Mavis
  const added = faker.helpers
    .arrayElements(
      uploadPatients.filter(
        (patient) => patient.contactRelationship_uuids.length < 2
      ),
      profile.contacts.added
    )
    .map((patient) =>
      generateContactRelationship(patient, false, {
        sources: [
          upload.type === UploadType.School
            ? ContactSource.ClassList
            : ContactSource.Cohort
        ],
        createdAt: upload.uploadedAt
      })
    )

  // Parents in Mavis who aren’t on their child’s row
  const archived = faker.helpers
    .arrayElements(
      uploadPatients.filter((patient) =>
        getParents(patient).some(({ uuid }) => !updated[uuid])
      ),
      profile.contacts.archived
    )
    .map((patient) =>
      faker.helpers.arrayElement(
        getParents(patient).filter(({ uuid }) => !updated[uuid])
      )
    )
    .map(({ uuid }) => uuid)

  return { added, updated, archived }
}

/**
 * @import { Child, Patient, Upload } from '../models.js'
 * @import { UploadProfile } from './upload-profile.js'
 */
