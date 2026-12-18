import {
  PatientStatus,
  PsdUsage,
  ReplyDecision,
  SessionConsentContacts,
  SessionPresetName,
  VaccineMethod
} from '../../../app/enums.js'
import { generateInstruction } from '../../../app/generators/instruction.js'
import { setMidday, today } from '../../../app/utils/date.js'
import { defineScenario } from '../define-scenario.js'
import { createSchoolSession } from '../helpers.js'
import { populateSession, commonTriageDecisions } from '../populate-session.js'
import { ResearchSessionTag } from '../research-sessions.js'

// How many children are in the session
const childCount = 60

// Only Year 8 children are due both flu and HPV vaccinations
const yearGroup = 8

// Share (%) of children with each programme status. Some children due vaccination
// only consented to the flu injection, so the session’s PSD setting can leave them out
const statusShares = [
  {
    status: PatientStatus.Due,
    share: 75,
    variants: [
      { share: 85, programmeOverrides: {} },
      {
        share: 15,
        programmeOverrides: {
          flu: { decision: ReplyDecision.OnlyAlternativeInjection }
        }
      }
    ]
  },
  { status: PatientStatus.Triage, share: 10 },
  { status: PatientStatus.Consent, share: 10 },
  { status: PatientStatus.Refused, share: 5 }
]

// Share of children who have consent for each choice of flu vaccine. There is only one
// HPV vaccine, so the choice of flu vaccine doesn’t change the HPV response
const vaccineChoiceShares = [
  {
    share: 75,
    overrides: {
      decision: ReplyDecision.Given,
      hasConsentForAlternativeVaccine: true
    }
  },
  {
    share: 25,
    overrides: {
      decision: ReplyDecision.Given,
      hasConsentForAlternativeVaccine: false
    }
  }
]

const refusalShares = [
  { share: 50, replies: [{ decision: ReplyDecision.Refused }] },
  { share: 50, replies: [{ decision: ReplyDecision.Declined }] }
]

const deferralShares = [{ share: 100, triage: commonTriageDecisions.delay }]

// Share (%) of children due a flu nasal spray who already have a PSD for it
const fluPsdShare = 50

export default defineScenario({
  name: 'Flu and HPV session with PSDs',
  description:
    `A Year 8 school session happening today that vaccinates for both flu and HPV, with ` +
    `${childCount} children. HCAs vaccinate under PSDs for all programmes and vaccine methods. ` +
    `About ${fluPsdShare}% of children due a flu nasal spray already have a flu PSD, but no ` +
    'child has an HPV PSD yet. Most children are due vaccination, and a few need triage, ' +
    'need consent or have a refusal. Flu sessions only work during the flu season.',
  run(context, shared) {
    const { hpvSecondarySchool: school, nurse } = shared

    const session = createSchoolSession(context, {
      school,
      nurse,
      presetName: SessionPresetName.HPV,
      date: setMidday(today()),
      consentContacts: SessionConsentContacts.NonRefusers
    })
    session.presetNames = [SessionPresetName.Flu, SessionPresetName.HPV]
    session.yearGroups = [yearGroup]
    session.hasRegistration = false
    session.setVgdProgrammes([], [])
    session.psdUsage = PsdUsage.All

    populateSession(context, {
      school,
      session,
      nurse,
      childCount,
      statusShares,
      vaccineChoiceShares,
      refusalShares,
      deferralShares
    })

    // Give some of the children due a flu nasal spray a flu PSD, so the PSD status
    // differs between programmes
    const fluPatientSessionsDueNasal = session.patientSessions.filter(
      ({ programme_id, patientProgramme }) =>
        programme_id === 'flu' &&
        patientProgramme.vaccine?.method === VaccineMethod.Intranasal &&
        session.canBulkInstructFor(patientProgramme)
    )
    const fluPsdCount = Math.round(
      (fluPatientSessionsDueNasal.length * fluPsdShare) / 100
    )
    const patientSessionsWithFluPsd = fluPatientSessionsDueNasal.slice(
      0,
      fluPsdCount
    )
    for (const patientSession of patientSessionsWithFluPsd) {
      patientSession.patientProgramme.giveInstruction(
        generateInstruction(patientSession, nurse)
      )
    }

    // A child who needs triage for both programmes
    const hpvPatientSessionNeedingTriage = session.patientSessions.find(
      ({ programme_id, patientProgramme }) =>
        programme_id === 'hpv' &&
        patientProgramme.status === PatientStatus.Triage
    )

    // A child with a flu PSD, but no HPV PSD
    const childWithFluPsdOnly = patientSessionsWithFluPsd[0]

    return {
      startUrl: session.uri,
      links: [
        {
          label: 'Session details',
          href: `${session.uri}/edit`,
          researchTags: [
            {
              tag: ResearchSessionTag.PsdsForAllProgrammes,
              label:
                '[3. PSDs per programme in a flu and HPV session] a. The PSD setting covers both programmes, or just the flu nasal spray'
            }
          ]
        },
        {
          label: 'PSDs',
          href: `${session.uri}/instructions`,
          researchTags: [
            {
              tag: ResearchSessionTag.PsdsForAllProgrammes,
              label:
                '[3. PSDs per programme in a flu and HPV session] b. PSD status for each programme, and filtering by programme'
            },
            {
              tag: ResearchSessionTag.PsdsForAllProgrammes,
              label:
                '[3. PSDs per programme in a flu and HPV session] d. Add PSDs in bulk: children counted for each programme (as a prescribing nurse)'
            }
          ]
        },
        {
          label: 'Child who needs triage for both programmes',
          href: hpvPatientSessionNeedingTriage.uri,
          researchTags: [
            {
              tag: ResearchSessionTag.PsdsForAllProgrammes,
              label:
                '[3. PSDs per programme in a flu and HPV session] c. Triage adds a PSD for one programme at a time (as a prescribing nurse)'
            }
          ]
        },
        {
          label: 'Child with a flu PSD but no HPV PSD',
          href: childWithFluPsdOnly.uri,
          researchTags: [
            {
              tag: ResearchSessionTag.PsdsForAllProgrammes,
              label:
                '[3. PSDs per programme in a flu and HPV session] e. Flu PSD but no HPV PSD: HCA can only record flu (switch between nurse and HCA)'
            }
          ]
        }
      ]
    }
  }
})
