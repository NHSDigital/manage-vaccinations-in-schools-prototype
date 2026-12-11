import { subMonths } from 'date-fns'

import {
  ProgrammeType,
  ReplyDecision,
  SessionConsentContacts,
  SessionPresetName
} from '../../../app/enums.js'
import { generateSelfConsent } from '../../../app/generators/consent.js'
import { Reply, School } from '../../../app/models.js'
import { today } from '../../../app/utils/date.js'
import { defineScenario } from '../define-scenario.js'
import {
  addToLastYearsSession,
  createLastYearsSchoolSessions,
  createPastReply,
  createPatientInSession,
  createSchoolSession,
  pickSessionDate
} from '../helpers.js'

// An SEN school with year groups past Year 11
const SEN_SCHOOL_ID = '777790'

// Groups of children on the scenarios page, by what each child shows
const LinkGroup = {
  Sessions: 'Sessions',
  ParentsNotAsked: 'Parents not asked, so the young person can self-consent',
  ParentsAsked: 'Aged 16 or over, but parents still asked'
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
    'Includes young people aged 16 or over whose parents are still asked, as they’re in Year 11 or at an SEN school.',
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

    // A parent responded last year, when their child was in Year 11
    const parentRespondedLastYearAt = subMonths(today(), 10)

    const children = [
      // Parents not asked
      {
        group: LinkGroup.ParentsNotAsked,
        label: 'Year 12, no response yet',
        session,
        yearGroup: 12
      },
      {
        group: LinkGroup.ParentsNotAsked,
        label: 'Year 13, gave consent themselves',
        session,
        yearGroup: 13,
        selfConsentDecision: ReplyDecision.Given
      },
      {
        group: LinkGroup.ParentsNotAsked,
        label: 'Year 12, refused consent themselves',
        session,
        yearGroup: 12,
        selfConsentDecision: ReplyDecision.Refused
      },
      {
        group: LinkGroup.ParentsNotAsked,
        label:
          'Year 12, parent gave MenACWY consent last year (in Year 11), which no longer counts',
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
        label: 'Year 12 at an SEN school, so parents asked',
        session: senSession,
        school: senSchool,
        yearGroup: 12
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
      session: childSession,
      school: childSchool = school,
      yearGroup,
      selfConsentDecision,
      parentDecisionLastYear
    } of children) {
      const { patient, patientSessions, parent } = createPatientInSession(
        context,
        {
          school: childSchool,
          session: childSession,
          programme_ids: childSession.programme_ids,
          yearGroup,
          isImmunocompromised: false,
          isPost16: true
        }
      )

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
      links.push({ group, label, href: linkedPatientSession.uri })
    }

    return {
      startUrl: `${session.uri}/patients`,
      links: [
        ...[session, senSession].map((linkedSession) => ({
          group: LinkGroup.Sessions,
          label: `Session: ${linkedSession.name}`,
          href: `${linkedSession.uri}/patients`
        })),
        ...links
      ]
    }
  }
})

/**
 * @import { Patient, PatientSession, User } from '../../../app/models.js'
 */
