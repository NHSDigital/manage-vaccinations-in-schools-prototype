import { fakerEN_GB as faker } from '@faker-js/faker'
import {
  endOfDay,
  isAfter,
  isBefore,
  startOfDay,
  subMonths,
  subYears
} from 'date-fns'

import { healthConditions } from '../../app/datasets/health-conditions.js'
import {
  ClinicAppointmentStatus,
  ClinicType,
  SessionConsentContacts,
  ContactSource,
  SessionPresets,
  TeamDefaults
} from '../../app/enums.js'
import { generateChild } from '../../app/generators/child.js'
import { generateClinicVaccinationPeriods } from '../../app/generators/clinic-vaccination-periods.js'
import { generateConsent } from '../../app/generators/consent.js'
import {
  generateContactRelationship,
  generateRespondentDetails
} from '../../app/generators/contact-relationship.js'
import { generateSession } from '../../app/generators/session.js'
import { getUploadProfile } from '../../app/generators/upload-profile.js'
import {
  Child,
  ClinicBooking,
  Consent,
  ContactRelationship,
  Patient,
  PatientSession,
  Session,
  Upload
} from '../../app/models.js'
import { getUnansweredHealthQuestions } from '../../app/utils/clinic-appointment.js'
import {
  addDays,
  getAcademicYear,
  getCurrentAcademicYear,
  removeDays,
  setMidday,
  today
} from '../../app/utils/date.js'
import {
  countAnswersNeedingTriage,
  generateHealthAnswersForQuestions
} from '../../app/utils/reply.js'
import { generateUploadChanges } from '../../app/utils/upload.js'

/**
 * Age range a child must be in today, if their year group allows
 *
 * @readonly
 * @enum {string}
 */
export const AgeRange = {
  Under16: 'Under 16',
  Aged16OrOver: '16 or over',
  Aged17OrOver: '17 or over'
}

// Youngest a child can be in each age range that has a lower limit
const minimumAgeForRange = {
  [AgeRange.Aged16OrOver]: 16,
  [AgeRange.Aged17OrOver]: 17
}

/**
 * Split a total into whole numbers that follow the given shares as closely as
 * possible, so 6% of 300 children is exactly 18 and the counts always add up
 *
 * @param {number} total - Total to split
 * @param {Array<number>} shares - Relative size of each part (they don’t need to add up to 100)
 * @returns {Array<number>} Whole number for each part
 */
function splitIntoCounts(total, shares) {
  const sumOfShares = shares.reduce((sum, share) => sum + share, 0)
  const exactCounts = shares.map((share) => (total * share) / sumOfShares)
  const counts = exactCounts.map(Math.floor)

  // Give any left over to the parts that lost the most by rounding down
  const leftOver = total - counts.reduce((sum, count) => sum + count, 0)
  exactCounts
    .map((exactCount, index) => ({ index, lost: exactCount - counts[index] }))
    .sort((a, b) => b.lost - a.lost)
    .slice(0, leftOver)
    .forEach(({ index }) => counts[index]++)

  return counts
}

/**
 * Share out a total number of children across options by their `share`, in a
 * random order. For example, 100 children shared 70/30 between two options
 * gives a shuffled list with 70 of one and 30 of the other
 *
 * @template {{ share: number }} Option
 * @param {Array<Option>} options - Options, each with a `share`
 * @param {number} total - Total number of items to share out
 * @returns {Array<Option>} One option for each item, in a random order
 */
export function spreadByShare(options, total) {
  const counts = splitIntoCounts(
    total,
    options.map(({ share }) => share)
  )

  return faker.helpers.shuffle(
    options.flatMap((option, index) => Array(counts[index]).fill(option))
  )
}

/**
 * Pick a school day for a session, about a week and a half from today. That’s
 * soon enough for consent to have opened, so parents can have responded, and
 * far enough away that they can still be chased for consent and children can
 * still be triaged
 *
 * @param {number} [daysAhead] - How many days from today to aim for
 * @returns {Date} Session date
 */
export function pickSessionDate(daysAhead = 10) {
  let date = addDays(today(), daysAhead)
  while ([0, 6].includes(date.getDay())) {
    date = addDays(date, 1)
  }

  return setMidday(date)
}

/**
 * Create a school session on a given date, with the consent window open
 * for the usual number of weeks before it
 *
 * @param {object} context - Context
 * @param {object} options - Options
 * @param {School} options.school - School
 * @param {User} options.nurse - Nurse who set the session up
 * @param {SessionPresetName} options.presetName - Name of the session preset
 * @param {boolean} options.turnOffRegistration - True, if NOT using registration
 * @param {Date} options.date - Session date
 * @param {SessionConsentContacts} options.consentContacts - Whether consent
 *   requests also go to children who already have a refusal
 * @returns {Session} Session
 */
export function createSchoolSession(
  context,
  { school, nurse, presetName, date, consentContacts, turnOffRegistration }
) {
  const preset = SessionPresets.find(({ name }) => name === presetName)

  // Reuse the usual session generator for realistic defaults (such as year
  // groups and protocols), then pin down the dates that matter. Year groups
  // include any extra ones the school’s team is commissioned for
  const session = generateSession(preset, nurse, {
    school_id: school.id,
    team: school.team
  })
  session.academicYear = getCurrentAcademicYear()
  session.date = date

  // Consent opens the team’s usual number of weeks before the session. If
  // that’s after today, parents can’t have responded yet
  session.consentOpenAt = removeDays(date, TeamDefaults.SessionOpenWeeks * 7)
  session.consentContacts = consentContacts

  // Session IDs are random, so make sure not to replace an existing session
  while (Session.findOne(session.id, context)) {
    session.id = faker.helpers.replaceSymbols('###')
  }

  // Turn off registration, if requested
  if (turnOffRegistration) {
    session.hasRegistration = false
  }

  return Session.create(session, context)
}

/**
 * Create a clinic session for the given programme preset, at a given clinic and date
 *
 * @param {object} context - Context
 * @param {object} options - Options
 * @param {string} options.clinic_id - Clinic ID
 * @param {User} options.nurse - Nurse who set the session up
 * @param {SessionPresetName} options.presetName - Name of the session preset
 * @param {ClinicType} options.clinicType - Clinic type
 * @param {Date} options.date - Session date
 * @returns {Session} Session
 */
export function createClinicSession(
  context,
  { clinic_id, nurse, presetName, clinicType, date }
) {
  const preset = SessionPresets.find(({ name }) => name === presetName)

  // Reuse the usual session generator for realistic defaults (such as
  // appointment lengths), then pin down the things that matter
  const session = generateSession(preset, nurse, { clinic_id })
  session.date = date
  // The date may be in an earlier academic year, for a clinic that’s already happened
  session.academicYear = getAcademicYear(date)
  session.clinicType = clinicType
  if (clinicType === ClinicType.DropIn) {
    // Report a single value for "Minutes per child" in drop-in clinics
    if (session.isFluOnlyClinic) {
      session.useTwoSlotsForInjectedFlu = false
    } else {
      session.vaccinationCountForLongAppointment = 0
    }
  }
  generateClinicVaccinationPeriods(session)

  // Session IDs are random, so make sure not to replace an existing session
  while (Session.findOne(session.id, context)) {
    session.id = faker.helpers.replaceSymbols('###')
  }

  return Session.create(session, context)
}

/**
 * Generate a child at a school in a particular year group
 *
 * @param {School} school - School
 * @param {number} yearGroup - Year group (Reception is 0)
 * @param {AgeRange} [ageRange] - Age range child must be in today, if their year group
 *   allows. Any age the year group allows, if not given
 * @param {Date} [under16On] - Make sure child was under 16 on this date, if their year group allows
 * @returns {Child} Child
 */
function generateChildInYearGroup(school, yearGroup, ageRange, under16On) {
  const child = generateChild({ [school.id]: school })

  // Children in Reception turn 5 in their school year, so are 4 on 1 September
  const birthYear = getCurrentAcademicYear() - (yearGroup + 4)

  // The generator occasionally makes children home educated, or too old for
  // school, so make sure this child is at the school and the right age
  child.school_id = school.id

  // Children in a year group are born in the 12 months from 1 September. Some
  // children in the oldest year groups are already 16, but the app assumes
  // children aged 16 or over give consent themselves, so they can’t be
  // waiting for a parent to respond, or have a parent who refused
  const bornFrom = new Date(birthYear - 1, 8, 1)
  const bornTo = new Date(birthYear, 7, 31)
  const isInYearGroup = (date) => date > bornFrom && date < bornTo

  // To be under 16 on a date, a child must be born less than 16 years before it
  let earliestDob = bornFrom
  const under16Date =
    under16On ?? (ageRange === AgeRange.Under16 ? today() : undefined)
  if (under16Date) {
    const bornAfter = addDays(subYears(under16Date, 16), 1)
    if (isInYearGroup(bornAfter)) {
      earliestDob = bornAfter
    }
  }

  // To be a minimum age today, a child must be born that many years ago
  let latestDob = bornTo
  const minimumAge = minimumAgeForRange[ageRange]
  if (minimumAge) {
    const reachedMinimumAgeOn = subYears(today(), minimumAge)
    if (isInYearGroup(reachedMinimumAgeOn)) {
      latestDob = reachedMinimumAgeOn
    }
  }

  if (earliestDob > latestDob) {
    throw new Error(
      `A child in Year ${yearGroup} can’t be ${ageRange} today and also under 16 on ${under16Date.toDateString()}`
    )
  }

  child.dob = faker.date.between({ from: earliestDob, to: latestDob })

  // The year group was also worked out from the original date of birth
  child.academicYearGroup = yearGroup

  return child
}

/**
 * Create a new child at a school, add them to a session (once for each of its
 * programmes). Consent requests are sent once every scenario has run (see
 * `sendConsentRequestsAndReminders`)
 *
 * @param {object} context - Context
 * @param {object} options - Options
 * @param {School} options.school - School
 * @param {Session} options.session - Session to add child to
 * @param {Array<string>} options.programme_ids - IDs of the programmes to add child for
 * @param {number} options.yearGroup - Child’s year group
 * @param {boolean} [options.isImmunocompromised] - Whether child is immunocompromised,
 *   and so may need extra doses, instead of leaving it to chance
 * @param {AgeRange} [options.ageRange] - Age of the child today, if their year
 *   group allows. Any age the year group allows, if not given
 * @param {Date} [options.under16On] - Make sure child was under 16 on this date, if their
 *   year group allows. For example, when a parent responded for them
 * @param {boolean} [options.hasOtherParent] - Make sure child has a second parent who can be
 *   reached by email, instead of leaving it to chance
 * @param {boolean} [options.hasContactDetails] - Whether the child’s parents can be
 *   contacted. If not, they have no email address or phone number, and there’s no
 *   second parent
 * @returns {{patient: Patient, patientSessions: Array<PatientSession>, parent: ContactRelationship, otherParent?: ContactRelationship}}
 *   Records created, with a patient session for each programme (in the order given)
 */
export function createPatientInSession(
  context,
  {
    school,
    session,
    programme_ids,
    yearGroup,
    isImmunocompromised,
    ageRange,
    under16On,
    hasOtherParent,
    hasContactDetails = true
  }
) {
  const child = generateChildInYearGroup(school, yearGroup, ageRange, under16On)
  if (isImmunocompromised !== undefined) {
    child.isImmunocompromised = isImmunocompromised
  }

  const patient = new Patient({ ...child })

  // Parents can only respond online, so any consent response counts as
  // delivered, if they can be reached by email
  const parent = generateContactRelationship(patient, true, {
    isEmailDelivered: true
  })
  if (!hasContactDetails) {
    parent.contacts = []
    delete parent.canSms
  }
  ContactRelationship.create(parent, context)
  patient.contactRelationship_uuids.push(parent.uuid)

  // A second parent would usually have contact details, so there isn’t one
  // if the parents can’t be contacted
  let otherParent
  if (hasOtherParent) {
    otherParent = generateContactRelationship(patient, false, {
      isEmailDelivered: true
    })
  } else if (hasContactDetails && faker.datatype.boolean(0.5)) {
    otherParent = generateContactRelationship(patient)
  }
  if (otherParent) {
    ContactRelationship.create(otherParent, context)
    patient.contactRelationship_uuids.push(otherParent.uuid)
  }

  Patient.create(patient, context)

  // Creating a record returns one without `context`, which is needed below
  const createdPatient = Patient.findOne(patient.uuid, context)

  const patientSessions = programme_ids.map((programme_id) => {
    const patientSession = new PatientSession(
      {
        createdAt: session.consentOpenAt,
        patient_uuid: createdPatient.uuid,
        programme_id,
        session_id: session.id
      },
      context
    )

    // Save the patient session first, so adding the child to the session can
    // find it and record that in their activity
    PatientSession.create(patientSession, context)

    createdPatient.addToSession(patientSession)

    // Keep the patient session that has `context`, which is needed later
    return patientSession
  })

  return { patient: createdPatient, patientSessions, parent, otherParent }
}

/**
 * Create a consent response from a parent, and link it to their child
 *
 * @param {object} context - Context
 * @param {object} options - Options
 * @param {Patient} options.patient - Child
 * @param {PatientSession} options.patientSession - Patient session
 * @param {ContactRelationship} options.parent - Parent giving the response
 * @param {object} options.overrides - What the response should be, instead of
 *   leaving it to chance (see `generateConsent`)
 * @param {Date} [options.createdAt] - When the parent responded, instead of
 *   leaving it to chance
 * @returns {Consent} Consent response
 */
export function createConsentReply(
  context,
  { patient, patientSession, parent, overrides, createdAt }
) {
  const generatedConsent = generateConsent(
    patientSession,
    parent,
    createdAt,
    overrides
  )
  if (!generatedConsent) {
    throw new Error('Could not generate a consent response')
  }

  const consent = new Consent(generatedConsent, context)
  consent.linkToPatient(patient)

  return Consent.create(consent, context)
}

/**
 * Create a clinic booking made by a parent, with a single appointment for
 * their child, and add the child to the clinic session for each programme
 * booked
 *
 * @param {object} context - Context
 * @param {object} options - Options
 * @param {Patient} options.patient - Child
 * @param {Session} options.session - Clinic session the appointment is in
 * @param {ContactRelationship} options.parent - Parent making the booking
 * @param {Date} options.createdAt - When the parent made the booking
 * @param {ClinicVaccinationChoices} options.vaccinationChoices - Programmes
 *   and vaccine choices for the appointment
 * @param {boolean} [options.hasHealthAnswers] - Whether the booking includes
 *   answers to health questions. A team can transfer bookings from another
 *   system without them
 * @param {boolean} [options.needsTriage] - Whether any health answers need triage
 * @param {ClinicAppointmentStatus} [options.status] - Appointment status, such
 *   as cancelled, or abandoned (not booked)
 * @param {Date} [options.cancelledAt] - When the appointment was cancelled, if
 *   it was
 * @param {boolean} [options.wasInvited] - Whether the parent was invited to
 *   book. Parents of young people who can consent for themselves aren’t, but
 *   can still book through an old or forwarded link
 * @returns {ClinicAppointment} Clinic appointment
 */
export function createClinicBooking(
  context,
  {
    patient,
    session,
    parent,
    createdAt,
    vaccinationChoices,
    hasHealthAnswers = true,
    needsTriage = false,
    status = ClinicAppointmentStatus.Booked,
    cancelledAt,
    wasInvited = true
  }
) {
  // Ask every health question for the vaccines chosen, as the parent would
  // have to do (given we don't have a patient uuid till after booking)
  let healthAnswers
  if (hasHealthAnswers) {
    const healthQuestions = getUnansweredHealthQuestions(
      vaccinationChoices,
      undefined,
      context
    )

    // Without a health condition, every health question is answered ‘No’
    let healthCondition
    if (needsTriage) {
      const healthConditionsNeedingTriage = Object.keys(
        healthConditions
      ).filter(
        (condition) =>
          countAnswersNeedingTriage(
            generateHealthAnswersForQuestions(healthQuestions, condition)
          ) > 0
      )
      healthCondition = faker.helpers.arrayElement(
        healthConditionsNeedingTriage
      )
    }

    healthAnswers = generateHealthAnswersForQuestions(
      healthQuestions,
      healthCondition
    )
  }

  // Parents book after being invited. Only invite for clinics this academic
  // year, as an invitation counts towards the child’s clinic status
  // now, whatever year it was for
  if (wasInvited && session.academicYear === getCurrentAcademicYear()) {
    patient.inviteToClinic(
      vaccinationChoices.selected_programme_ids,
      removeDays(createdAt, 3)
    )
  }

  const booking = new ClinicBooking(
    {
      createdAt,
      contactRelationship: generateRespondentDetails(parent, {
        createdAt,
        source: ContactSource.ClinicBooking
      })
    },
    context
  )

  // Use the first time that can be booked, or the session’s date if none can
  const [firstBookableStartAt] =
    session.bookableStartTimesForVaccinationChoices(vaccinationChoices)

  const appointment = booking.addAppointment({
    patient_uuid: patient.uuid,
    child: new Child({
      firstName: patient.firstName,
      lastName: patient.lastName,
      dob: patient.dob,
      address: { ...patient.address }
    }),
    parentalRelationship: parent.relationship,
    parentalRelationshipOther: parent.relationshipOther,
    parentHasParentalResponsibility: parent.hasParentalResponsibility,
    preferredPostcode: session.clinic?.postalCode,
    session_id: session.id,
    startAt: firstBookableStartAt ?? session.date,
    ...vaccinationChoices,
    healthAnswers,
    status,
    cancelledAt
  })

  ClinicBooking.create(booking, context)

  // An abandoned booking was never made, so the child isn’t in the session
  if (status === ClinicAppointmentStatus.Abandoned) {
    return appointment
  }

  for (const programme_id of vaccinationChoices.selected_programme_ids) {
    const patientSession = new PatientSession(
      {
        createdAt,
        patient_uuid: patient.uuid,
        programme_id,
        session_id: session.id
      },
      context
    )

    // Save the patient session first, so adding the child to the session can
    // find it and record that in their activity
    PatientSession.create(patientSession, context)

    patient.addToSession(patientSession)
  }

  appointment.addBookingDetailsToContactRelationship()

  return appointment
}

/**
 * Create a school session last year, with consent opening the team’s usual
 * number of weeks before it. Children can be added to it, so their parents
 * can respond to its consent requests, but they weren’t vaccinated
 *
 * @param {object} context - Context
 * @param {object} options - Options
 * @param {School} options.school - School
 * @param {User} options.nurse - Nurse who set the session up
 * @param {SessionPresetName} options.presetName - Name of the session preset
 * @param {Date} options.date - Session date
 * @returns {Session} Session
 */
function createLastYearsSchoolSession(
  context,
  { school, nurse, presetName, date }
) {
  const preset = SessionPresets.find(({ name }) => name === presetName)

  const session = generateSession(preset, nurse, {
    school_id: school.id,
    team: school.team
  })
  session.date = setMidday(date)
  session.academicYear = getAcademicYear(session.date)
  session.consentOpenAt = removeDays(
    session.date,
    TeamDefaults.SessionOpenWeeks * 7
  )
  session.consentContacts = SessionConsentContacts.NonRefusers

  // Session IDs are random, so make sure not to replace an existing session
  while (Session.findOne(session.id, context)) {
    session.id = faker.helpers.replaceSymbols('###')
  }

  return Session.create(session, context)
}

/**
 * Create as few sessions at the school last year as it takes for every
 * backdated response to fall in one of their consent windows. The responses
 * are spread over a few months, so they can expire on the dates each child
 * needs, which is too long for a single consent window
 *
 * @param {object} context - Context
 * @param {object} options - Options
 * @param {School} options.school - School
 * @param {User} options.nurse - Nurse who set the sessions up
 * @param {SessionPresetName} options.presetName - Name of the session preset
 * @param {Array<Date>} options.responseDates - When parents responded
 * @returns {Array<Session>} Sessions, oldest first
 */
export function createLastYearsSchoolSessions(
  context,
  { school, nurse, presetName, responseDates }
) {
  const sessions = []
  const datesOldestFirst = [...responseDates].sort((a, b) => a - b)

  for (const responseDate of datesOldestFirst) {
    if (findSessionWithConsentOpenOn(sessions, responseDate)) {
      continue
    }

    // Open consent the day before this response, so the request was sent
    // first, and hold the session as late as that allows, so its consent
    // window covers as many later responses as possible
    let date = addDays(responseDate, TeamDefaults.SessionOpenWeeks * 7 - 1)
    while ([0, 6].includes(date.getDay())) {
      date = removeDays(date, 1)
    }

    sessions.push(
      createLastYearsSchoolSession(context, {
        school,
        nurse,
        presetName,
        date
      })
    )
  }

  return sessions
}

/**
 * Find the session whose consent window was open on a given date
 *
 * @param {Array<Session>} sessions - Sessions
 * @param {Date} date - Date
 * @returns {Session|undefined} Session
 */
export function findSessionWithConsentOpenOn(sessions, date) {
  return sessions.find(
    (session) =>
      !isBefore(date, startOfDay(session.consentOpenAt)) &&
      !isAfter(date, endOfDay(session.consentCloseAt))
  )
}

/**
 * Add a child to one of last year’s sessions, before their parents responded
 * to its consent request
 *
 * @param {object} context - Context
 * @param {Patient} patient - Child
 * @param {Session} session - One of last year’s sessions
 * @returns {PatientSession} Patient session
 */
export function addToLastYearsSession(context, patient, session) {
  const patientSession = new PatientSession(
    {
      createdAt: session.consentOpenAt,
      patient_uuid: patient.uuid,
      programme_id: session.programme_ids[0],
      session_id: session.id
    },
    context
  )
  PatientSession.create(patientSession, context)
  patient.addToSession(patientSession)

  return patientSession
}

/**
 * Create a consent response from a parent, submitted on a given date in last
 * academic year’s session
 *
 * @param {object} context - Context
 * @param {object} options - Options
 * @param {Patient} options.patient - Child
 * @param {PatientSession} options.patientSession - Child in one of last year’s sessions
 * @param {ContactRelationship} options.parent - Parent giving the response
 * @param {ReplyDecision} options.decision - Parent’s decision
 * @param {Date} options.createdAt - When the parent responded
 * @param {boolean} [options.isInvalidated] - Whether a nurse marked the response as invalid
 * @param {Date} [options.invalidatedAt] - When a nurse marked the response as invalid, if known
 * @param {boolean} [options.needsTriage] - Whether any health answers need triage
 * @param {ReplyRefusal} [options.refusalReason] - Reason for refusing, if the
 *   decision is to refuse, instead of leaving it to chance
 * @returns {Consent} Consent response
 */
export function createPastReply(
  context,
  {
    patient,
    patientSession,
    parent,
    decision,
    createdAt,
    isInvalidated,
    invalidatedAt,
    needsTriage = false,
    refusalReason
  }
) {
  const generatedConsent = generateConsent(patientSession, parent, createdAt, {
    decision,
    needsTriage,
    refusalReason
  })
  if (!generatedConsent) {
    throw new Error('Could not generate a consent response')
  }

  const consent = new Consent(
    { ...generatedConsent, isInvalidated, invalidatedAt },
    context
  )
  consent.linkToPatient(patient)

  return Consent.create(consent, context)
}

/**
 * Create an upload uploaded yesterday, with the given records in its file
 *
 * @param {object} context - Context
 * @param {User} nurse - Nurse who uploaded (and approved) the file
 * @param {object} options - Options
 * @param {string} options.fileName - File name
 * @param {UploadType} options.type - Upload type
 * @param {School} [options.school] - School (class lists only)
 * @param {Array<object>} options.records - Records in the file
 * @param {object} [options.profile] - Changes to the default profile
 * @param {boolean} [options.approved] - Upload has been approved
 * @returns {Upload} Upload
 */
export function createUpload(context, nurse, options) {
  const { fileName, type, school, records, profile, approved } = options
  const uploadedAt = removeDays(today(), 1)

  const upload = new Upload(
    {
      type,
      fileName,
      createdAt: uploadedAt,
      createdBy_uid: nurse.uid,
      uploadedAt,
      uploadedBy_uid: nurse.uid,
      ...(school && {
        school_id: school.id,
        yearGroups: school.yearGroups
      }),
      ...(approved && {
        approvedAt: uploadedAt,
        approvedBy_uid: nurse.uid
      }),
      records
    },
    context
  )

  generateUploadChanges(upload, context, getUploadProfile(profile))

  return Upload.create(upload, context)
}

// Consent given for routine programmes expires this many months after it was submitted
export const givenConsentExpiryMonths = 15

/**
 * Get the date a parent must have given consent, for it to expire a given
 * number of days from today (or have expired that many days ago, if negative)
 *
 * @param {number} days - Days from today until consent expires
 * @returns {Date} Date consent was given
 */
export function givenConsentExpiringIn(days) {
  return subMonths(addDays(today(), days), givenConsentExpiryMonths)
}

/**
 * @import { ClinicType, ReplyDecision, ReplyRefusal, SessionPresetName, UploadType } from '../../app/enums.js'
 * @import { ClinicAppointment, ClinicVaccinationChoices, School, User } from '../../app/models.js'
 */
