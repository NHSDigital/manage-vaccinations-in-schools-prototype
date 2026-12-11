import { subMonths } from 'date-fns'

import {
  ClinicType,
  ProgrammeType,
  ReplyDecision,
  ReplyRefusal,
  SessionConsentContacts,
  SessionPresetName
} from '../../../app/enums.js'
import { generateSelfConsent } from '../../../app/generators/consent.js'
import { Reply, School } from '../../../app/models.js'
import { removeDays, today } from '../../../app/utils/date.js'
import { defineScenario } from '../define-scenario.js'
import {
  addToLastYearsSession,
  createClinicBooking,
  createClinicSession,
  createConsentReply,
  createLastYearsSchoolSessions,
  createPastReply,
  createPatientInSession,
  createSchoolSession,
  pickSessionDate
} from '../helpers.js'

// An SEN school with year groups past Year 11
const SEN_SCHOOL_ID = '777790'

// Clinic for the clinic session today
const CLINIC_ID = 'M86014' // The Forum Health Centre

// User research session for 16+ self-consent (see `research-sessions.js`)
const RESEARCH_TAG = 'young-people-16-plus'

// Groups of children on the scenarios page, by what each child shows
const LinkGroup = {
  Sessions: 'Sessions',
  ParentsNotAsked: 'Parents not asked, so the young person can self-consent',
  ParentsAsked: 'Aged 16 or over, but parents still asked',
  Clinic: 'Clinic today'
}

/**
 * Record a young person’s own consent response, given to a nurse at the
 * session
 *
 * @param {object} context - Context
 * @param {Patient} patient - Young person
 * @param {PatientSession} patientSession - Patient session
 * @param {User} nurse - Nurse recording the response
 * @param {ReplyDecision} decision - Young person’s decision
 */
function recordSelfConsent(context, patient, patientSession, nurse, decision) {
  const selfConsent = Reply.create(
    generateSelfConsent(patientSession, nurse, { decision }),
    context
  )

  patient.addReply(selfConsent)
}

export default defineScenario({
  name: 'Self-consent for young people aged 16 or over',
  description:
    'Young people in Year 12 or above who are aged 16 or over, and not at an SEN school, give consent themselves. ' +
    'Their parents aren’t asked, and any responses from parents don’t count. ' +
    'Includes young people aged 16 or over whose parents are still asked, as they’re in Year 11 or at an SEN school, ' +
    'and a clinic today, with one young person to add as a drop-in, and one booked into it by a parent.',
  run(context, shared) {
    const { doublesSecondarySchool: school, nurse } = shared
    const senSchool = School.findOne(SEN_SCHOOL_ID, context)

    // Sessions today, so a nurse can record young people’s own responses. The
    // catch-up session includes MMR, which this team is commissioned to give in
    // Years 12 and 13
    const session = createSchoolSession(context, {
      school,
      nurse,
      presetName: SessionPresetName.SummerCatchup,
      date: pickSessionDate(0),
      consentContacts: SessionConsentContacts.NonRefusers,
      turnOffRegistration: true
    })
    const senSession = createSchoolSession(context, {
      school: senSchool,
      nurse,
      presetName: SessionPresetName.Doubles,
      date: pickSessionDate(0),
      consentContacts: SessionConsentContacts.NonRefusers,
      turnOffRegistration: true
    })

    // An upcoming session, so a young person whose parent refused can ask to
    // be vaccinated at it. It’s only a few days away, so it’s before the
    // Christmas holidays if the research is in mid-December
    const upcomingSession = createSchoolSession(context, {
      school,
      nurse,
      presetName: SessionPresetName.SummerCatchup,
      date: pickSessionDate(3),
      consentContacts: SessionConsentContacts.NonRefusers,
      turnOffRegistration: true
    })

    // A clinic today, which parents can book into and young people can also
    // drop in to
    const clinic = createClinicSession(context, {
      clinic_id: CLINIC_ID,
      nurse,
      presetName: SessionPresetName.SummerCatchup,
      clinicType: ClinicType.Open,
      date: pickSessionDate(0)
    })

    // A parent responded last year, when their child was in Year 11
    const parentRespondedLastYearAt = subMonths(today(), 10)

    const children = [
      // Parents not asked
      {
        group: LinkGroup.ParentsNotAsked,
        label: 'Year 12, no response yet',
        researchLabel: 'Scenario 1: Year 12, aged 16, no response',
        session,
        yearGroup: 12
      },
      {
        group: LinkGroup.ParentsNotAsked,
        label: 'Year 12, gave consent themselves',
        researchLabel: 'Scenario 4: Year 12, existing self-consent',
        session,
        yearGroup: 12,
        selfConsentDecision: ReplyDecision.Given
      },
      {
        group: LinkGroup.ParentsNotAsked,
        label: 'Year 12, refused consent themselves',
        researchLabel: 'Scenario 5: Year 12, recorded refusal',
        session,
        yearGroup: 12,
        selfConsentDecision: ReplyDecision.Refused
      },
      {
        group: LinkGroup.ParentsNotAsked,
        label:
          'Year 12, parent gave MenACWY consent last year (in Year 11, before they turned 16), which no longer counts',
        researchLabel: 'Scenario 2: Year 12, previous parental consent',
        session,
        yearGroup: 12,
        parentDecisionLastYear: ReplyDecision.Given
      },

      // Parents still asked
      {
        group: LinkGroup.ParentsAsked,
        label: 'Aged 16 in Year 11, so parents asked and Gillick offered',
        session,
        yearGroup: 11
      },
      {
        group: LinkGroup.ParentsAsked,
        label:
          'Aged 16 in Year 11, parent refused for an upcoming session, but the young person wants to be vaccinated',
        researchLabel: 'Scenario 3: Year 11, previous parental refusal',
        session: upcomingSession,
        yearGroup: 11,
        parentDecision: ReplyDecision.Refused
      },
      {
        group: LinkGroup.ParentsAsked,
        label: 'Year 12 at an SEN school, so parents asked',
        researchLabel: 'Scenario 7: Year 12, SEND, parental consent requested',
        session: senSession,
        school: senSchool,
        yearGroup: 12
      },

      // Clinics
      {
        group: LinkGroup.Clinic,
        label:
          'Aged 16 in Year 11, with no response from parents, drops in to the clinic (add them from their programme page)',
        researchLabel: 'Scenario 6a: Clinic drop-in, Year 11, aged 16',
        session: upcomingSession,
        yearGroup: 11,
        isDroppingIn: true
      },
      {
        group: LinkGroup.Clinic,
        label:
          'Year 12, booked into a clinic by a parent through an old or forwarded link',
        researchLabel:
          'Scenario 6b: Clinic appointment booked by a parent, Year 12',
        session: clinic,
        yearGroup: 12,
        isBookedByParent: true
      }
    ]

    const lastYearsSchoolSessions = createLastYearsSchoolSessions(context, {
      school,
      nurse,
      presetName: SessionPresetName.Doubles,
      responseDates: children
        .filter(({ parentDecisionLastYear }) => parentDecisionLastYear)
        .map(() => parentRespondedLastYearAt)
    })

    const links = []
    for (const {
      group,
      label,
      researchLabel,
      session: childSession,
      school: childSchool = school,
      yearGroup,
      selfConsentDecision,
      parentDecision,
      parentDecisionLastYear,
      isBookedByParent,
      isDroppingIn
    } of children) {
      const { patient, parent, ...created } = createPatientInSession(context, {
        school: childSchool,
        session: childSession,
        // A clinic booking adds the young person to the clinic itself
        programme_ids: isBookedByParent ? [] : childSession.programme_ids,
        yearGroup,
        isImmunocompromised: false,
        isPost16: true,
        // The parent’s response last year has to be from before they turned 16
        ...(parentDecisionLastYear && {
          under16On: parentRespondedLastYearAt
        })
      })
      let { patientSessions } = created

      // Parents of young people who can consent for themselves aren’t invited
      // to book, but can still use a link they already have
      if (isBookedByParent) {
        createClinicBooking(context, {
          patient,
          session: childSession,
          parent,
          createdAt: removeDays(today(), 5),
          vaccinationChoices: {
            selected_programme_ids: ['menacwy', 'td-ipv']
          },
          wasInvited: false
        })
        patientSessions = patient.patientSessions.filter(
          ({ session_id }) => session_id === childSession.id
        )
      }

      // A parent refused for personal reasons, so the young person may still
      // want to be vaccinated
      if (parentDecision) {
        for (const patientSession of patientSessions) {
          createConsentReply(context, {
            patient,
            patientSession,
            parent,
            overrides: {
              decision: parentDecision,
              refusalReason: ReplyRefusal.Personal
            }
          })
        }
      }

      // Young people give a response for each programme in the session
      if (selfConsentDecision) {
        for (const patientSession of patientSessions) {
          recordSelfConsent(
            context,
            patient,
            patientSession,
            nurse,
            selfConsentDecision
          )
        }
      }

      if (parentDecisionLastYear) {
        createPastReply(context, {
          patient,
          patientSession: addToLastYearsSession(
            context,
            patient,
            lastYearsSchoolSessions[0]
          ),
          parent,
          decision: parentDecisionLastYear,
          createdAt: parentRespondedLastYearAt
        })
      }

      // Link to MenACWY, the programme last year’s parent response was for
      const linkedPatientSession =
        patientSessions.find(
          ({ programme }) => programme.type === ProgrammeType.MenACWY
        ) ?? patientSessions[0]
      // Someone dropping in to a clinic isn’t in it yet, so staff add
      // them from their programme page
      links.push({
        group,
        label,
        href: isDroppingIn
          ? linkedPatientSession.patientProgramme.uri
          : linkedPatientSession.uri,
        ...(researchLabel && {
          researchTags: [{ tag: RESEARCH_TAG, label: researchLabel }]
        })
      })
    }

    return {
      startUrl: `${session.uri}/patients`,
      links: [
        ...[session, upcomingSession, senSession, clinic].map(
          (linkedSession) => ({
            group: LinkGroup.Sessions,
            label: `Session: ${linkedSession.name}`,
            href: `${linkedSession.uri}/patients`
          })
        ),
        ...links
      ]
    }
  }
})

/**
 * @import { Patient, PatientSession, User } from '../../../app/models.js'
 */
