import { fakerEN_GB as faker } from '@faker-js/faker'

import { healthConditions } from '../datasets/health-conditions.js'
import {
  ContactSource,
  ProgrammeType,
  ReplyDecision,
  ReplyMethod,
  ReplyRefusal,
  VaccineCriteria
} from '../enums.js'
import { Consent, Reply } from '../models.js'
import { today } from '../utils/date.js'
import {
  generateHealthAnswers,
  getHealthConditionsNeedingTriage,
  getRefusalReason,
  generateTriageNote
} from '../utils/reply.js'

import {
  generateCommunicationNeeds,
  generateRespondentDetails
} from './contact-relationship.js'

/**
 * Generate fake consent
 *
 * @param {PatientSession} patientSession - Patient session
 * @param {ContactRelationship} contactRelationship - Contact
 * @param {Date} [lastConsentCreatedAt] - Date previous consent response created
 * @param {object} [overrides] - Choices to make instead of leaving them to chance
 * @param {ReplyDecision} [overrides.decision] - Decision
 * @param {boolean} [overrides.hasConsentForAlternativeVaccine] - Gives consent
 *   for the alternative vaccine, if the decision is to give consent: also
 *   accepting the injection for flu, or wanting the gelatine-free vaccine only
 *   for MMR
 * @param {boolean} [overrides.needsTriage] - Answers to health questions do (or
 *   do not) need triage
 * @param {ReplyRefusal} [overrides.refusalReason] - Reason for refusing, if the
 *   decision is to refuse
 * @returns {Consent|undefined} Consent
 */
export function generateConsent(
  patientSession,
  contactRelationship,
  lastConsentCreatedAt,
  overrides = {}
) {
  const child = patientSession.patient
  const programme = patientSession.programme
  const session = patientSession.session

  // Can’t create a consent response if no contact associated with child
  if (!contactRelationship) {
    return
  }

  // Can’t create a consent response if no contact details
  if (!contactRelationship.hasContactDetails) {
    return
  }

  // Decision
  const decision =
    overrides.decision ??
    faker.helpers.weightedArrayElement([
      { value: ReplyDecision.Given, weight: 80 },
      { value: ReplyDecision.Declined, weight: 8 },
      { value: ReplyDecision.Refused, weight: 8 },
      ...(ProgrammeType.Flu === programme.type
        ? [{ value: ReplyDecision.OnlyAlternativeInjection, weight: 4 }]
        : [])
    ])

  const isFluProgramme = programme.type === ProgrammeType.Flu
  const isMMRProgramme = programme.type === ProgrammeType.MMR

  // Has the contact given consent for the alternative vaccine? For flu, that’s
  // also accepting the injection. For MMR, it’s wanting the vaccine without
  // gelatine only
  let hasConsentForAlternativeVaccine = false
  if (isFluProgramme && decision === ReplyDecision.Given) {
    hasConsentForAlternativeVaccine =
      overrides.hasConsentForAlternativeVaccine ?? faker.datatype.boolean(0.75)
  } else if (isMMRProgramme && decision === ReplyDecision.Given) {
    hasConsentForAlternativeVaccine =
      overrides.hasConsentForAlternativeVaccine ?? faker.datatype.boolean(0.1)
  }

  // Reply method
  const method = faker.helpers.weightedArrayElement([
    { value: ReplyMethod.Website, weight: 8 },
    { value: ReplyMethod.Phone, weight: 1 },
    { value: ReplyMethod.Paper, weight: 1 }
  ])

  let vaccineCriteria = VaccineCriteria.Injection
  if (isFluProgramme && decision !== ReplyDecision.OnlyAlternativeInjection) {
    vaccineCriteria = VaccineCriteria.Intranasal
  }

  const vaccine = programme.vaccines.find(
    ({ method }) => method === vaccineCriteria
  )

  // Without a health condition, every health question is answered ‘No’
  let healthCondition
  if (overrides.needsTriage === undefined) {
    healthCondition = faker.helpers.objectKey(healthConditions)
  } else if (overrides.needsTriage) {
    healthCondition = faker.helpers.arrayElement(
      getHealthConditionsNeedingTriage(vaccine)
    )
  }

  const healthAnswers = generateHealthAnswers(vaccine, healthCondition)
  const triageNote = generateTriageNote(healthAnswers, healthCondition)
  const refusalReason =
    overrides.refusalReason ?? getRefusalReason(programme.type, decision)

  // If decision is declined then a follow-up consultation was requested
  const hasRequestedConsultation =
    decision === ReplyDecision.Declined &&
    [
      ReplyRefusal.Medical,
      ReplyRefusal.Other,
      ReplyRefusal.OutsideSchool,
      ReplyRefusal.Personal
    ].includes(refusalReason)

  const nowAt = today()
  const sessionClosedBeforeToday =
    session.consentCloseAt.valueOf() < nowAt.valueOf()
  const consentWindowOpensAfterToday =
    session.consentOpenAt.valueOf() > nowAt.valueOf()

  // If session hasn’t opened yet, don’t generate a consent
  if (consentWindowOpensAfterToday) {
    return
  }

  const createdAt =
    lastConsentCreatedAt ||
    faker.date.between({
      from: session.consentOpenAt,
      to: sessionClosedBeforeToday ? session.consentCloseAt : nowAt
    })

  return new Consent({
    createdAt,
    child,
    decision,
    method,
    ...(decision === ReplyDecision.Given && {
      hasConsentForAlternativeVaccine
    }),
    ...([
      ReplyDecision.Given,
      ReplyDecision.OnlyAlternativeInjection,
      ReplyDecision.OnlyMenACWY,
      ReplyDecision.OnlyTdIPV
    ].includes(decision) && { healthAnswers, triageNote }),
    // Consent for only one of two vaccines also gives a reason for not wanting the other
    ...([
      ReplyDecision.Declined,
      ReplyDecision.Refused,
      ReplyDecision.OnlyMenACWY,
      ReplyDecision.OnlyTdIPV
    ].includes(decision) && {
      refusalReason,
      ...(refusalReason === ReplyRefusal.AlreadyVaccinated && {
        refusalReasonDetails: 'My child had the vaccination at our GP surgery.'
      }),
      ...(refusalReason === ReplyRefusal.GettingElsewhere && {
        refusalReasonDetails:
          'My child is getting the vaccination at our GP surgery.'
      }),
      ...(refusalReason === ReplyRefusal.Medical && {
        refusalReasonDetails:
          'My child has recently had chemotherapy and her immune system needs time to recover.'
      }),
      ...(refusalReason === ReplyRefusal.OutsideSchool && {
        refusalReasonDetails:
          'My child gets anxious in situations where there are a lot of people.'
      }),
      ...(refusalReason === ReplyRefusal.Other && {
        refusalReasonOther: 'My family rejects vaccinations on principle.'
      }),
      hasRequestedConsultation
    }),
    contactRelationship_uuid: contactRelationship.uuid,
    // Details the parent gave about themselves in their response
    contactRelationship_: generateRespondentDetails(contactRelationship, {
      createdAt,
      source: ContactSource.ConsentResponse
    }),
    // Communication needs given in the response
    ...generateCommunicationNeeds(contactRelationship),
    programme_id: programme.id,
    session_id: session.id
  })
}

/**
 * Generate a young person’s own consent response, recorded in person by a
 * nurse at the start of a session
 *
 * Health answers are all ‘No’, so the response doesn’t need triage
 *
 * @param {PatientSession} patientSession - Patient session
 * @param {User} nurse - Nurse recording the response
 * @param {object} [overrides] - Choices to make instead of leaving them to chance
 * @param {ReplyDecision} [overrides.decision] - Decision: given or refused
 * @returns {Reply} Consent response
 */
export function generateSelfConsent(patientSession, nurse, overrides = {}) {
  const child = patientSession.patient
  const programme = patientSession.programme
  const session = patientSession.session

  const decision =
    overrides.decision ??
    faker.helpers.weightedArrayElement([
      { value: ReplyDecision.Given, weight: 9 },
      { value: ReplyDecision.Refused, weight: 1 }
    ])
  const hasGivenConsent = decision === ReplyDecision.Given

  const isFluProgramme = programme.type === ProgrammeType.Flu
  const vaccineCriteria = isFluProgramme
    ? VaccineCriteria.Intranasal
    : VaccineCriteria.Injection
  const vaccine = programme.vaccines.find(
    ({ method }) => method === vaccineCriteria
  )

  // Recorded just before the young person is registered and vaccinated, but
  // never in the future (for a session happening today)
  const sessionStartAt = new Date(session.date)
  sessionStartAt.setMinutes(sessionStartAt.getMinutes() - 15)
  const createdAt = sessionStartAt < today() ? sessionStartAt : today()

  return new Reply({
    createdAt,
    createdBy_uid: nurse.uid,
    child,
    patient_uuid: child.uuid,
    decision,
    method: ReplyMethod.InPerson,
    hasSelfConsent: true,
    ...(hasGivenConsent && {
      healthAnswers: generateHealthAnswers(vaccine, null),
      ...(isFluProgramme && { hasConsentForAlternativeVaccine: true })
    }),
    ...(!hasGivenConsent && { refusalReason: ReplyRefusal.Personal }),
    programme_id: programme.id,
    session_id: session.id
  })
}

/**
 * @import { ContactRelationship, PatientSession, User } from '../models.js'
 */
