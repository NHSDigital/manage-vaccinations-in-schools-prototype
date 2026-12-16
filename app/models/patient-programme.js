import { addMonths, addYears, isAfter, isBefore, max, min } from 'date-fns'

import activity from '../datasets/activity.js'
import {
  AuditEventType,
  ConsentStatus,
  ConsentVaccineCriteria,
  InstructionStatus,
  PatientClinicStatus,
  PatientConsentStatus,
  PatientDeferredStatus,
  PatientDueStatus,
  PatientIneligibleStatus,
  PatientRefusedStatus,
  PatientSchoolStatus,
  PatientStatus,
  ProgrammeType,
  RecordVaccineCriteria,
  ReplyDecision,
  ScreenStatus,
  ScreenVaccineCriteria,
  SessionStatus,
  SessionType,
  VaccinationOutcome
} from '../enums.js'
import {
  AuditEvent,
  ClinicAppointment,
  Instruction,
  Patient,
  Programme,
  Reply,
  Session,
  Vaccination
} from '../models.js'
import {
  formatDate,
  getCurrentAcademicYear,
  getDateValueDifference,
  isBetweenDates,
  today
} from '../utils/date.js'
import {
  getInstructionStatusProperties,
  getPatientClinicStatusProperties,
  getPatientSchoolStatusProperties,
  getPatientStatusProperties
} from '../utils/enum-properties.js'
import { ordinal } from '../utils/number.js'
import {
  canSendConsentReminder,
  canSendConsentRequest,
  getConsentRequestDescription,
  getConsentRequestNeeds,
  getConsentStatus,
  getConsentStatusDescription,
  getHealthAnswersDescription,
  getInstructionStatus,
  getLatestReplyFromEachRespondent,
  getScreenStatus,
  getScreenStatusDescription,
  getPatientConsentStatus,
  getPatientDeferredStatus,
  getPatientDeferredDescription,
  getPatientTriageStatus,
  getPatientRefusedStatus,
  getPatientSchoolStatus,
  getPatientStatus,
  getPatientStatusDescription,
  getPatientVaccinatedStatus,
  getVaccinationOutcome
} from '../utils/patient-programme.js'
import {
  countAnswersNeedingTriage,
  getConsentHealthAnswers,
  getConsentRefusalReasons
} from '../utils/reply.js'
import {
  formatProgrammeStatus,
  formatTag,
  formatWithSecondaryText,
  formatVaccineCriteria
} from '../utils/string.js'
import {
  getScreenStatusesForConsentMethod,
  getScreenStatusesForPsd,
  getScreenVaccineCriteria
} from '../utils/triage.js'

import { BaseModel } from './base.js'

/**
 * Why a triage stopped counting before it expired
 *
 * @readonly
 * @enum {string}
 */
const TriageInvalidationReason = {
  NewResponse: 'New response',
  ResponseInvalidated: 'Response invalidated',
  AppointmentCancelled: 'Appointment cancelled'
}

/**
 * @typedef {object} TriageInvalidation
 * @property {Date} invalidatedAt - When the triage was invalidated
 * @property {TriageInvalidationReason} reason - Why it was invalidated
 */

/**
 * @typedef {BaseModelOptions & object} PatientProgrammeOptions
 * @property {number} [academicYear] - Programme year
 * @property {boolean} [wasInvitedToClinic] - Invited to clinic
 */

/**
 * @class Patient Programme
 */
export class PatientProgramme extends BaseModel {
  static ns = 'patientProgramme'

  /**
   * @param {PatientProgrammeOptions} options - Options
   * @param {object} [context] - Context
   */
  constructor(options, context) {
    super(options, context)

    /** @type {string|undefined} */
    this.patient_uuid

    /** @type {Patient|undefined} */
    this.patient

    /** @type {string|undefined} */
    this.programme_id

    /** @type {Programme|undefined} */
    this.programme

    this.context = context
    this.academicYear = options?.academicYear || this.#currentAcademicYear
    this.wasInvitedToClinic = options?.wasInvitedToClinic
  }

  /**
   * Current academic year for today’s date
   *
   * @returns {number} Academic year a date sits within
   */
  get #currentAcademicYear() {
    return getCurrentAcademicYear()
  }

  /**
   * Get patient programme ID
   *
   * @returns {string} Patient programme ID
   */
  get id() {
    if (this.programme.isSeasonal) {
      return this.#currentAcademicYear === this.academicYear
        ? this.programme.id
        : `${this.programme.id}-${this.academicYear}`
    }

    return this.programme.id
  }

  /**
   * Get programme name
   *
   * @returns {string} Programme name
   */
  get name() {
    if (this.programme.type === ProgrammeType.MMR && this.patient?.age <= 6) {
      return 'MMRV'
    }

    if (this.programme.type === ProgrammeType.Flu) {
      const seasonStartAt = this.programme.getSeasonStartAt(this.academicYear)
      const seasonEndAt = this.programme.getSeasonEndAt(this.academicYear)

      return `Flu (${seasonStartAt.getFullYear()} to ${seasonEndAt.getFullYear()} season)`
    }

    return this.programme.name
  }

  /**
   * Is active programme
   *
   * @returns {boolean} Is active programme
   */
  get isActive() {
    return this.academicYear === this.#currentAcademicYear
  }

  /**
   * Get audit events for this patient programme
   *
   * @returns {Array<AuditEvent>} Audit events
   */
  get auditEvents() {
    return [...this.patient.events, ...this.#consentExpiryEvents]
      .map((auditEvent) => new AuditEvent(auditEvent, this.context))
      .filter(({ type }) => type === AuditEventType.ProgrammeNote)
      .filter(({ programme_ids }) =>
        programme_ids?.some((id) => this.programme_id === id)
      )
      .filter(({ createdAt }) =>
        isBetweenDates(
          createdAt,
          this.eligibilityStartAt,
          this.eligibilityEndAt
        )
      )
      .sort((a, b) => getDateValueDifference(b.createdAt, a.createdAt))
  }

  /**
   * Get events for consent that has expired, including consent superseded by
   * a newer response from the same respondent, as superseded responses are
   * still listed until they expire
   *
   * Worked out from responses, rather than stored, as expiry happens with the
   * passing of time, not when someone does something
   *
   * @returns {Array<Partial<AuditEvent>>} Audit events
   */
  get #consentExpiryEvents() {
    return (this.#allDeliveredReplies ?? [])
      .filter(
        (reply) =>
          reply.hasGivenConsent && reply.hasExpired && !reply.isInvalidated
      )
      .map((reply) => ({
        name: activity.consent.expired(reply),
        type: AuditEventType.ProgrammeNote,
        createdAt: reply.expiresAt,
        programme_ids: [this.programme_id]
      }))
  }

  /**
   * Get messages sent for this patient programme about a session, using a
   * given template
   *
   * @param {string} messageTemplate - Message template
   * @param {Session} session - Session
   * @returns {Array<AuditEvent>} Messages sent, oldest first
   */
  #messagesSentForSession(messageTemplate, session) {
    return this.patient.events
      .map((event) => new AuditEvent(event, this.context))
      .filter(
        (auditEvent) =>
          auditEvent.messageTemplate === messageTemplate &&
          auditEvent.programme_ids?.includes(this.programme_id) &&
          String(auditEvent.session_id) === String(session.id)
      )
      .sort((a, b) => getDateValueDifference(a.createdAt, b.createdAt))
  }

  /**
   * Get consent requests sent for a session, both automatic and manual
   * (manual requests have `createdBy_uid` set)
   *
   * There’s one message for each contact a request went to
   *
   * @param {Session} session - Session
   * @returns {Array<AuditEvent>} Consent requests, oldest first
   */
  getConsentRequestsForSession(session) {
    return this.#messagesSentForSession('invite', session)
  }

  /**
   * Should consent be requested from the child’s parents for a school
   * session, and why (or why not)?
   *
   * @param {Session} session - School session
   * @returns {ConsentRequestNeeds|undefined} Decision, or nothing if it’s
   *   not a school session
   */
  getConsentRequestNeedsForSession(session) {
    return getConsentRequestNeeds(this, session)
  }

  /**
   * Is/was consent for the given session sought from the child’s parents?
   *
   * @param {Session} session - Session
   * @returns {boolean} Consent is sought from parents
   */
  usesParentalConsentForSession(session) {
    return this.#usesParentalConsentInAcademicYear(session.academicYear)
  }

  /**
   * Is consent in this programme’s academic year requested from the child’s
   * parents?
   *
   * @returns {boolean} Consent is sought from parents
   */
  get usesParentalConsent() {
    return this.#usesParentalConsentInAcademicYear(this.academicYear)
  }

  /**
   * Is consent in an academic year sought from the child’s parents?
   *
   * Legally, a young person can consent for themselves from age 16, but we
   * still ask parents for consent if the child is in Year 11 or below, aged
   * under 16 or at a SEN school. Schools prefer teams to still ask parents of
   * 16+ children in Year 11, so parents don’t feel they weren’t given a say.
   *
   * @param {number} academicYear - Academic year, for example 2025
   * @returns {boolean} Consent is sought from parents
   */
  #usesParentalConsentInAcademicYear(academicYear) {
    const isInYear11OrBelow =
      this.#getYearGroupInAcademicYear(academicYear) <= 11
    const isUnder16 = !this.patient.isPost16
    const isAtSenSchool = Boolean(this.patient.school?.isSen)

    return isInYear11OrBelow || isUnder16 || isAtSenSchool
  }

  /**
   * Describe whether consent requests and reminders for a school session will
   * be (or were) sent, and to whom
   *
   * @param {Session} session - School session
   * @returns {string|undefined} Description (Markdown), or nothing if it’s not
   *   a school session
   */
  getConsentRequestDescriptionForSession(session) {
    return getConsentRequestDescription(this, session)
  }

  /**
   * Get responses that counted towards consent at a given date: only the
   * latest from each respondent before then, ignoring responses invalidated
   * by then and any that say nothing about consent
   *
   * Responses that have expired since are included, as they may still have
   * counted at that date
   *
   * @param {Date} date - Date
   * @returns {Array<Reply>} Responses, newest first
   */
  getRepliesCountingTowardsConsentAt(date) {
    const repliesBeforeDate = (this.#allDeliveredReplies ?? []).filter(
      (reply) =>
        !this.#wasReplyInvalidatedBefore(reply, date) &&
        reply.decision !== ReplyDecision.NoResponse &&
        isBefore(reply.createdAt, date)
    )

    return getLatestReplyFromEachRespondent(repliesBeforeDate)
  }

  /**
   * Was a response received between two dates?
   *
   * @param {Date} startDate - Start date
   * @param {Date} [endDate] - End date, or none for up to now
   * @returns {boolean} A response was received between the dates
   */
  hasReplyBetween(startDate, endDate) {
    return (this.replies ?? []).some(
      (reply) =>
        reply.decision !== ReplyDecision.NoResponse &&
        !isBefore(reply.createdAt, startDate) &&
        (!endDate || isBefore(reply.createdAt, endDate))
    )
  }

  /**
   * Get consent reminders sent for a session, both automatic and manual
   * (manual reminders have `createdBy_uid` set)
   *
   * There’s one message for each contact a reminder went to
   *
   * @param {Session} session - Session
   * @returns {Array<AuditEvent>} Consent reminders, oldest first
   */
  getConsentRemindersForSession(session) {
    return this.#messagesSentForSession('invite-reminder', session)
  }

  /**
   * Get summary details of the consent reminders sent for a session
   *
   * @param {Session} session - Session
   * @returns {{count: number, lastSentAt: Date|undefined}} Number of consent
   *   reminders sent, and date last reminder sent
   */
  getConsentRemindersSummaryForSession(session) {
    const consentReminders = this.getConsentRemindersForSession(session)

    // Reminders sent to several contacts at once count as one reminder
    const sentAtTimes = consentReminders.map(({ createdAt }) =>
      createdAt.valueOf()
    )

    return {
      count: new Set(sentAtTimes).size,
      lastSentAt: consentReminders.at(-1)?.createdAt
    }
  }

  /**
   * Can staff send a consent request for a session themselves?
   *
   * @param {Session} session - Session
   * @returns {boolean} A consent request can be sent
   */
  canSendConsentRequestForSession(session) {
    return canSendConsentRequest(this, session)
  }

  /**
   * Can staff send a consent reminder for a session themselves?
   *
   * @param {Session} session - Session
   * @returns {boolean} A consent reminder can be sent
   */
  canSendConsentReminderForSession(session) {
    return canSendConsentReminder(this, session)
  }

  /**
   * Get every triage note for this programme, including expired ones, oldest
   * first
   *
   * Not all of these are still current, so use `triageNotes` for that instead
   *
   * @returns {Array<AuditEvent>} Audit events
   */
  get #allTriageNotes() {
    return this.auditEvents
      .filter(({ type }) => type === AuditEventType.ProgrammeNote)
      .filter(({ programme_ids }) => programme_ids.includes(this.programme_id))
      .filter(({ status }) => status)
      .sort((a, b) => getDateValueDifference(a.createdAt, b.createdAt))
  }

  /**
   * Get triage notes that are still current, oldest first
   *
   * @returns {Array<AuditEvent>} Audit events
   */
  get triageNotes() {
    return this.#allTriageNotes.filter(
      (triageNote) => !this.#isPreviousTriage(triageNote)
    )
  }

  /**
   * Get previous triage notes that no longer count, because the health
   * answers they reviewed have expired, or a newer response invalidated them,
   * oldest first
   *
   * @returns {Array<AuditEvent>} Audit events
   */
  get previousTriageNotes() {
    return this.#allTriageNotes.filter((triageNote) =>
      this.#isPreviousTriage(triageNote)
    )
  }

  /**
   * Does a triage no longer count?
   *
   * @param {AuditEvent} triageNote - Triage note
   * @returns {boolean} Triage has expired or been invalidated
   */
  #isPreviousTriage(triageNote) {
    return (
      this.hasTriageExpired(triageNote) ||
      this.hasTriageBeenInvalidated(triageNote)
    )
  }

  /**
   * Get responses whose health answers were reviewed in a triage, i.e. those
   * giving consent before the triage was recorded, that still counted at the time
   *
   * @param {AuditEvent} triageNote - Triage note
   * @returns {Array<Reply>} Responses
   */
  #getRepliesReviewedInTriage(triageNote) {
    const triagedAt = new Date(triageNote.createdAt)

    return (this.#allDeliveredReplies ?? []).filter(
      (reply) =>
        reply.hasGivenConsent &&
        !isAfter(new Date(reply.createdAt), triagedAt) &&
        !this.#wasReplyInvalidatedBefore(reply, triagedAt)
    )
  }

  /**
   * Had a response been invalidated (or its clinic booking cancelled) by a
   * given date?
   *
   * If we don’t know when it was invalidated, assume it was before the date,
   * as it was for responses before we recorded that
   *
   * @param {Reply} reply - Response
   * @param {Date} date - Date
   * @returns {boolean} Response had been invalidated by the date
   */
  #wasReplyInvalidatedBefore(reply, date) {
    if (!reply.isInvalidated) {
      return false
    }

    return !reply.invalidatedAt || !isAfter(reply.invalidatedAt, date)
  }

  /**
   * Get the date a triage expires, which is when the last of the health
   * answers it reviewed expires
   *
   * A response without health answers, like a clinic booking that skipped
   * questions already answered, doesn’t keep a triage outcome alive, because
   * the triage wasn’t based on anything in it. But if _none_ of the responses
   * reviewed had health answers (for example, if the child was triaged in
   * person), the triage lasts until the last of those responses expires
   *
   * @param {AuditEvent} triageNote - Triage note
   * @returns {Date|undefined} Expiry date, or undefined if it never expires
   */
  getTriageExpiresAt(triageNote) {
    const reviewedReplies = this.#getRepliesReviewedInTriage(triageNote)

    // Without any responses to base it on, we can’t tell when it expires
    if (reviewedReplies.length === 0) {
      return
    }

    const reviewedRepliesWithHealthAnswers = reviewedReplies.filter(
      (reply) => Object.keys(reply.healthAnswers ?? {}).length > 0
    )
    const repliesTriageIsBasedOn =
      reviewedRepliesWithHealthAnswers.length > 0
        ? reviewedRepliesWithHealthAnswers
        : reviewedReplies

    // If any response it’s based on never expires, neither does the triage
    const expiryDates = repliesTriageIsBasedOn.map((reply) => reply.expiresAt)
    if (expiryDates.some((expiryDate) => !expiryDate)) {
      return
    }

    return max(expiryDates)
  }

  /**
   * Has a triage expired?
   *
   * @param {AuditEvent} triageNote - Triage note
   * @returns {boolean} Triage has expired
   */
  hasTriageExpired(triageNote) {
    const expiryDate = this.getTriageExpiresAt(triageNote)
    return expiryDate ? isAfter(today(), expiryDate) : false
  }

  /**
   * Get when and why a triage was invalidated, if it was
   *
   * There are two ways a triage can become invalidated:
   *  - by the removal of health answers it addressed e.g. invalidating a consent
   *  - by the addition of new health answers
   *
   * Note that health answers can end up being removed or outdated if a consent
   * form response is invalidated, a clinic appointment is cancelled, or a
   * parent's response is superseded by a newer response from the same parent.
   *
   * Re addition of answers, a new clinic booking made by the team for the same
   * parent (which skips questions they’ve already answered) only invalidates a
   * triage outcome if it adds answers that need triage, or changes the vaccine
   * method. A booking made online by a parent asks every question again, so it
   * replaces their earlier answers, like any other new response. And a
   * consent response from a *new* contact *adds* answers rather than replacing any,
   * so it only invalidates a "Safe to vaccinate" outcome if its answers need triage
   * or it doesn’t include the vaccine method triage approved
   *
   * @param {AuditEvent} triageNote - Triage note
   * @returns {TriageInvalidation|undefined} Invalidation, or undefined if the
   *   triage hasn’t been invalidated
   */
  getTriageInvalidation(triageNote) {
    const invalidations = [
      ...this.#getTriageInvalidationsByRemovedAnswers(triageNote),
      ...this.#getTriageInvalidationsByAddedAnswers(triageNote)
    ]

    // The first one is when the triage stopped counting
    return invalidations.sort((a, b) =>
      getDateValueDifference(a.invalidatedAt, b.invalidatedAt)
    )[0]
  }

  /**
   * Get ways a triage was invalidated by the health answers it was based on
   * no longer counting
   *
   * @param {AuditEvent} triageNote - Triage note
   * @returns {Array<TriageInvalidation>} Invalidations
   */
  #getTriageInvalidationsByRemovedAnswers(triageNote) {
    const triagedAt = new Date(triageNote.createdAt)
    const reviewedReplies = this.#getRepliesReviewedInTriage(triageNote)
    const invalidations = []

    // Responses marked as invalid, or clinic bookings cancelled, since
    for (const reply of reviewedReplies) {
      if (reply.isInvalidated) {
        invalidations.push({
          invalidatedAt: reply.invalidatedAt,
          reason: reply.clinicAppointment_uuid
            ? TriageInvalidationReason.AppointmentCancelled
            : TriageInvalidationReason.ResponseInvalidated
        })
      }
    }

    // Responses replaced by a newer one from the same person
    const respondents = new Set(
      reviewedReplies.map((reply) => reply.respondent)
    )
    for (const respondent of respondents) {
      const reviewedRepliesFromRespondent = reviewedReplies.filter(
        (reply) => reply.respondent === respondent
      )

      // Responses are newest first, so the first is their latest one
      let replyInEffect = reviewedRepliesFromRespondent[0]

      // Questions they’d answered, so we can tell if a booking asked them again
      const answeredQuestions = new Set(
        reviewedRepliesFromRespondent.flatMap((reply) =>
          Object.keys(reply.healthAnswers ?? {})
        )
      )

      const newerReplies = this.#getRepliesSinceTriage(triagedAt).filter(
        (reply) => reply.respondent === respondent
      )
      for (const newerReply of newerReplies) {
        if (
          !this.#doesBookingKeepEarlierAnswers(
            newerReply,
            replyInEffect,
            answeredQuestions,
            triageNote.status
          )
        ) {
          invalidations.push({
            invalidatedAt: new Date(newerReply.createdAt),
            reason: TriageInvalidationReason.NewResponse
          })
          break
        }

        replyInEffect = newerReply
        for (const question of Object.keys(newerReply.healthAnswers ?? {})) {
          answeredQuestions.add(question)
        }
      }
    }

    return invalidations
  }

  /**
   * Get ways a triage was invalidated by someone else giving consent with
   * new health answers
   *
   * @param {AuditEvent} triageNote - Triage note
   * @returns {Array<TriageInvalidation>} Invalidations
   */
  #getTriageInvalidationsByAddedAnswers(triageNote) {
    if (!this.#isSafeToVaccinateStatus(triageNote.status)) {
      return []
    }

    const triagedAt = new Date(triageNote.createdAt)
    const reviewedRespondents = new Set(
      this.#getRepliesReviewedInTriage(triageNote).map(
        (reply) => reply.respondent
      )
    )

    return this.#getRepliesSinceTriage(triagedAt)
      .filter(
        (reply) =>
          reply.hasGivenConsent &&
          !reviewedRespondents.has(reply.respondent) &&
          (countAnswersNeedingTriage(reply.healthAnswers) > 0 ||
            !this.#doesReplyIncludeTriagedMethod(reply, triageNote.status))
      )
      .map((reply) => ({
        invalidatedAt: new Date(reply.createdAt),
        reason: TriageInvalidationReason.NewResponse
      }))
  }

  /**
   * Get responses given since a triage, oldest first
   *
   * Includes responses since marked as invalid (or bookings since cancelled),
   * as the triage was already invalidated when they were given
   *
   * @param {Date} triagedAt - When the triage was recorded
   * @returns {Array<Reply>} Responses
   */
  #getRepliesSinceTriage(triagedAt) {
    return (this.#allDeliveredReplies ?? [])
      .filter(
        (reply) =>
          reply.decision !== ReplyDecision.NoResponse &&
          isAfter(new Date(reply.createdAt), triagedAt)
      )
      .sort((a, b) => getDateValueDifference(a.createdAt, b.createdAt))
  }

  /**
   * Does a response from the same person keep the earlier answers a triage was
   * based on, so the triage still counts?
   *
   * Only a clinic booking made by the team does, as it doesn’t ask questions
   * the person has already answered. (Parents booking online are always asked
   * every question, as we don’t know who the child is yet, so their answers
   * replace the earlier ones.) And only if the booking adds no answers needing
   * triage, and either keeps the same vaccine method, or chooses one of the
   * methods allowed before. It must also still include any vaccine method the
   * triage decided was safe
   *
   * @param {Reply} newerReply - Newer response from the same person
   * @param {Reply} earlierReply - Their earlier response in effect
   * @param {Set<string>} answeredQuestions - Health questions they’d answered
   * @param {ScreenStatus} triageStatus - Triage status
   * @returns {boolean} Newer response keeps the earlier answers
   */
  #doesBookingKeepEarlierAnswers(
    newerReply,
    earlierReply,
    answeredQuestions,
    triageStatus
  ) {
    const isBookingFromKnownContact = Boolean(
      newerReply.clinicAppointment_uuid && newerReply.contactRelationship_uuid
    )
    if (!isBookingFromKnownContact || !newerReply.hasGivenConsent) {
      return false
    }

    const hasAskedAnsweredQuestionsAgain = Object.keys(
      newerReply.healthAnswers ?? {}
    ).some((question) => answeredQuestions.has(question))
    if (hasAskedAnsweredQuestionsAgain) {
      return false
    }

    if (countAnswersNeedingTriage(newerReply.healthAnswers) > 0) {
      return false
    }

    const earlierCriteria = earlierReply.vaccineCriteria
    const newerCriteria = newerReply.vaccineCriteria
    const isSameMethod = newerCriteria === earlierCriteria
    const hasChosenOneOfEarlierMethods =
      earlierCriteria === ConsentVaccineCriteria.IntranasalPreferred &&
      [
        ConsentVaccineCriteria.IntranasalOnly,
        ConsentVaccineCriteria.AlternativeFluInjectionOnly
      ].includes(newerCriteria)
    if (!isSameMethod && !hasChosenOneOfEarlierMethods) {
      return false
    }

    if (this.#isSafeToVaccinateStatus(triageStatus)) {
      return this.#doesReplyIncludeTriagedMethod(newerReply, triageStatus)
    }

    return true
  }

  /**
   * Did a triage decide it was safe to vaccinate?
   *
   * @param {ScreenStatus} triageStatus - Triage status
   * @returns {boolean} Triage decided it was safe to vaccinate
   */
  #isSafeToVaccinateStatus(triageStatus) {
    return [
      ScreenStatus.Vaccinate,
      ScreenStatus.VaccinateAlternativeFluInjectionOnly,
      ScreenStatus.VaccinateAlternativeMMRInjectionOnly,
      ScreenStatus.VaccinateIntranasalOnly
    ].includes(triageStatus)
  }

  /**
   * Has a triage been invalidated?
   *
   * @param {AuditEvent} triageNote - Triage note
   * @returns {boolean} Triage has been invalidated
   */
  hasTriageBeenInvalidated(triageNote) {
    return Boolean(this.getTriageInvalidation(triageNote))
  }

  /**
   * Does a response giving consent include the vaccine method a triage
   * approved?
   *
   * @param {Reply} reply - Response giving consent
   * @param {ScreenStatus} triageStatus - Triage status
   * @returns {boolean} Response includes the approved vaccine method
   */
  #doesReplyIncludeTriagedMethod(reply, triageStatus) {
    switch (triageStatus) {
      case ScreenStatus.VaccinateAlternativeFluInjectionOnly:
        // Approved the flu injection
        return reply.hasConsentForInjection
      case ScreenStatus.VaccinateAlternativeMMRInjectionOnly:
        // Approved the gelatine-free vaccine, which any consent for MMR
        // includes
        return true
      case ScreenStatus.Vaccinate:
      case ScreenStatus.VaccinateIntranasalOnly:
      default:
        // Approved the standard vaccine (nasal spray, for flu)
        return (
          reply.decision !== ReplyDecision.OnlyAlternativeInjection &&
          !reply.hasConsentForGelatineFreeVaccineOnly
        )
    }
  }

  /**
   * Get description of when a triage was invalidated, or when it expires (or
   * expired)
   *
   * @param {AuditEvent} triageNote - Triage note
   * @returns {string|undefined} Validity description
   */
  getTriageValidityDescription(triageNote) {
    const invalidation = this.getTriageInvalidation(triageNote)
    if (invalidation) {
      const formattedInvalidatedDate = formatDate(invalidation.invalidatedAt, {
        dateStyle: 'long'
      })

      switch (invalidation.reason) {
        case TriageInvalidationReason.ResponseInvalidated:
          return `Invalidated ${formattedInvalidatedDate}, as a response it was based on was marked as invalid`
        case TriageInvalidationReason.AppointmentCancelled:
          return `Invalidated ${formattedInvalidatedDate}, as a clinic booking it was based on was cancelled`
        case TriageInvalidationReason.NewResponse:
        default:
          return `Invalidated ${formattedInvalidatedDate} by a new response`
      }
    }

    const expiryDate = this.getTriageExpiresAt(triageNote)
    if (!expiryDate) {
      return
    }

    const formattedExpiryDate = formatDate(expiryDate, { dateStyle: 'long' })

    return this.hasTriageExpired(triageNote)
      ? `Expired ${formattedExpiryDate}`
      : `Expires ${formattedExpiryDate}`
  }

  /**
   * Get patient sessions for this patient programme
   *
   * @returns {Array<PatientSession>} Patient sessions
   */
  get patientSessions() {
    return this.patient?.patientSessions
      .filter(
        ({ programme_id, session }) =>
          programme_id === this.programme_id &&
          session.academicYear === this.academicYear
      )
      .sort((a, b) => getDateValueDifference(a.session.date, b.session.date))
  }

  /**
   * Get most recent patient session
   *
   * @returns {PatientSession|undefined} Patient session
   */
  get lastPatientSession() {
    if (this.patientSessions?.length > 0) {
      return this.patientSessions.at(-1)
    }
  }

  /**
   * Get the patient’s year group in a given academic year
   *
   * For example, a child in Year 12 now was in Year 11 last academic year
   *
   * @param {number} academicYear - Academic year, for example 2025
   * @returns {number} Year group in that academic year
   */
  #getYearGroupInAcademicYear(academicYear) {
    return this.patient.yearGroup + (academicYear - this.#currentAcademicYear)
  }

  /**
   * Is the child in the SAIS team’s cohort for this programme, in this
   * programme’s academic year?
   *
   * The SAIS team is the one responsible for the child’s school. Its cohort
   * is the children it proactively invites to school sessions and clinics:
   *
   * - children in the year groups the team vaccinates for this programme
   * - for flu, children clinically at risk who are past those year groups
   *
   * @returns {boolean} Is in SAIS cohort
   */
  get isInSaisCohort() {
    const school = this.patient.school
    const team = school?.team

    // Without a responsible team, there are no year groups to apply
    if (!team) {
      return true
    }

    const yearGroupInAcademicYear = this.#getYearGroupInAcademicYear(
      this.academicYear
    )

    const yearGroups = team.getYearGroupsForProgramme(
      this.programme,
      this.academicYear,
      school.isSen
    )

    if (yearGroups.includes(yearGroupInAcademicYear)) {
      return true
    }

    // Children clinically at risk for flu stay in the flu cohort even after they
    // pass the year groups the team vaccinates
    const isFlu = this.programme.type === ProgrammeType.Flu
    const isPastYearGroups = yearGroupInAcademicYear > Math.max(...yearGroups)
    if (isFlu && this.patient.isClinicallyAtRiskForFlu && isPastYearGroups) {
      return true
    }

    return false
  }

  /**
   * Can be invited to a school session for this programme
   *
   * @returns {boolean} Can be invited to a school session
   */
  get canInviteToSchoolSession() {
    return (
      this.status !== PatientStatus.Ineligible &&
      this.status !== PatientStatus.Vaccinated &&
      this.isInSaisCohort
    )
  }

  /**
   * Get the patient's clinic status for this programme
   *
   * @returns {PatientClinicStatus|false} - Patient’s clinic status for this programme, or false if clinic not applicable
   */
  get clinicStatus() {
    // Work backwards from the most complete status

    // Booked into a clinic that hasn't happened / isn't happening yet?
    if (
      this.patientSessions.some(
        ({ session }) =>
          session.type === SessionType.Clinic &&
          ![SessionStatus.Completed, SessionStatus.Closed].includes(
            session.status
          )
      )
    ) {
      return PatientClinicStatus.Booked
    }

    // Invited to a clinic?
    if (this.wasInvitedToClinic) {
      return PatientClinicStatus.Invited
    }

    // Is the child at least eligible for vaccination at clinic, and in a year
    // group the team is commissioned to invite?
    if (this.canOfferClinicCatchup && this.isInSaisCohort) {
      return PatientClinicStatus.Ready
    }

    return false
  }

  /**
   * Get the patient's status for this programme for a school user
   *
   * @returns {PatientSchoolStatus} - Patient’s status for school user
   */
  get schoolStatus() {
    return getPatientSchoolStatus(this)
  }

  /**
   * If a child's at clinic for other vaccinations, can we also offer this programme?
   *
   * @returns {boolean} - true if we can offer this vaccination, false otherwise
   */
  get canOfferClinicCatchup() {
    return this.canVaccinateAtClinic && !this.hasSchoolSessionPending
  }

  /**
   * Can the child be vaccinated (assuming we get the right consent and triage statuses, if required)?
   *
   * @returns {boolean} OK to invite to clinic for a vaccination based on patient status (`true`), or otherwise (`false`)
   */
  get canVaccinateAtClinic() {
    const { status } = this

    switch (status) {
      case PatientStatus.Ineligible:
        return false
      case PatientStatus.Consent:
      case PatientStatus.SelfConsent:
      case PatientStatus.Triage:
      case PatientStatus.Due:
        return true
      case PatientStatus.Deferred: {
        switch (this.patientDeferred) {
          case PatientDeferredStatus.DoNotVaccinate:
            return false
          case PatientDeferredStatus.DelayVaccination: {
            const firstSafeDate = this.triageNotes?.at(-1)?.statusInvalidAt
            return firstSafeDate === undefined || today() > firstSafeDate
          }
          default:
            return true
        }
      }
      case PatientStatus.Refused: {
        // Parent refused but wanted a follow-up --> OK to invite
        if (this.patientRefused === PatientRefusedStatus.FollowUp) {
          return true
        }

        // Parent(s) refused on grounds of it being in school --> OK to invite
        if (this?.lastPatientSession?.isVaccinationWantedOutsideSchool) {
          return true
        }

        // Any other refusal reason is a hard no for clinic
        return false
      }
      default:
        return false
    }
  }

  /**
   * Does the patient still have a chance to get vaccinated at school this academic year?
   *
   * @returns {boolean} If there's still a chance for school vaccination (`true`), or otherwise (`false`)
   */
  get hasSchoolSessionPending() {
    const school = this.patient?.school
    if (school?.isHomeOrUnknown) {
      return false
    }

    const latestSchoolSession = school?.sessions
      ?.filter(({ programme_ids }) => programme_ids.includes(this.programme_id))
      ?.at(-1)
    return (
      ![
        SessionStatus.Completed,
        SessionStatus.Closed,
        SessionStatus.Cancelled
      ].includes(latestSchoolSession?.status) &&
      latestSchoolSession?.academicYear === this.#currentAcademicYear
    )
  }

  /**
   * Get clinics for this programme by session status
   *
   * @param {SessionStatus} status - Session status
   * @returns {Array<Session>} Clinics targeting this programme and status
   */
  #clinicsWithStatus(status) {
    return Session.findAll(this.context)
      ?.filter(({ programme_ids }) => programme_ids.includes(this.programme_id))
      ?.filter(({ type }) => type === SessionType.Clinic)
      ?.filter((session) => session.status === status)
  }

  /**
   * Get active clinics for this programme
   *
   * @returns {Array<Session>} Active clinics targeting this programme
   */
  get activeClinics() {
    return this.#clinicsWithStatus(SessionStatus.Active)
  }

  /**
   * Get number of active clinics for this programme
   *
   * @returns {number} Number of active clinics targeting this programme
   */
  get activeClinicsCount() {
    return this.activeClinics?.length || 0
  }

  /**
   * Get scheduled clinics for this programme
   *
   * @returns {Array<Session>} Scheduled clinics targeting this programme
   */
  get scheduledClinics() {
    return this.#clinicsWithStatus(SessionStatus.Planned)
  }

  /**
   * Get number of scheduled clinics for this programme
   *
   * @returns {number} Number of scheduled clinics targeting this programme
   */
  get scheduledClinicsCount() {
    return this.scheduledClinics?.length || 0
  }

  /**
   * Get the date a patient starts a year group
   *
   * @param {number} yearGroup - Year group
   * @returns {Date} 1 September of the academic year they’re in that year group
   */
  #getYearGroupStartAt(yearGroup) {
    const academicYear =
      this.#currentAcademicYear + (yearGroup - this.patient.yearGroup)

    return new Date(academicYear, 8, 1)
  }

  /**
   * Get the date a patient finishes a year group
   *
   * @param {number} yearGroup - Year group
   * @returns {Date} End of 31 August of the academic year they’re in that year group
   */
  #getYearGroupEndAt(yearGroup) {
    const academicYear =
      this.#currentAcademicYear + (yearGroup - this.patient.yearGroup)

    return new Date(academicYear + 1, 7, 31, 23, 59, 59)
  }

  /**
   * Get the last year group a patient is eligible for this programme in
   *
   * - Children clinically at risk for flu have no upper year group for flu
   * - Children at SEN schools can have a later upper year group
   *
   * @returns {number|undefined} Last eligible year group, if there is one
   */
  get #eligibilityEndYearGroup() {
    const isFlu = this.programme.type === ProgrammeType.Flu
    if (isFlu && this.patient.isClinicallyAtRiskForFlu) {
      return
    }

    const isAtSenSchool = this.patient.school?.isSen
    if (isAtSenSchool && this.programme.senEligibilityEndYearGroup) {
      return this.programme.senEligibilityEndYearGroup
    }

    return this.programme.eligibilityEndYearGroup
  }

  /**
   * Date patient becomes eligible for programme
   *
   * Eligibility starts from a year group or an age. Seasonal programmes also
   * start no earlier than the start of the season.
   *
   * @returns {Date|undefined} Date patient becomes eligible for programme
   */
  get eligibilityStartAt() {
    if (!this.programme) {
      return
    }

    const { eligibilityStartAgeInMonths, eligibilityStartYearGroup } =
      this.programme

    let startAt
    if (eligibilityStartYearGroup !== undefined) {
      startAt = this.#getYearGroupStartAt(eligibilityStartYearGroup)
    } else if (eligibilityStartAgeInMonths !== undefined) {
      startAt = addMonths(this.patient.dob, eligibilityStartAgeInMonths)
    }

    if (this.programme.isSeasonal) {
      const seasonStartAt = this.programme.getSeasonStartAt(this.academicYear)

      return startAt ? max([startAt, seasonStartAt]) : seasonStartAt
    }

    return startAt
  }

  /**
   * Date patient passes the programme’s year group or age limit
   *
   * Unlike `eligibilityEndAt`, this ignores the end of a seasonal programme.
   *
   * @returns {Date|undefined} Date patient ages out, if the programme has a limit
   */
  get #agedOutAt() {
    const eligibilityEndYearGroup = this.#eligibilityEndYearGroup
    const { eligibilityEndAge } = this.programme

    if (eligibilityEndYearGroup !== undefined) {
      return this.#getYearGroupEndAt(eligibilityEndYearGroup)
    }

    if (eligibilityEndAge !== undefined) {
      return addYears(this.patient.dob, eligibilityEndAge)
    }
  }

  /**
   * Date patient no longer eligible for programme
   *
   * Eligibility ends after a year group or at an age, or never ends. Seasonal
   * programmes also end no later than the end of the season.
   *
   * @returns {Date|undefined} Date patient no longer eligible for programme
   */
  get eligibilityEndAt() {
    if (!this.programme) {
      return
    }

    const endAt = this.#agedOutAt

    if (this.programme.isSeasonal) {
      const seasonEndAt = this.programme.getSeasonEndAt(this.academicYear)

      return endAt ? min([endAt, seasonEndAt]) : seasonEndAt
    }

    return endAt
  }

  /**
   * Is not yet eligible for programme
   *
   * @returns {boolean} Is not yet eligible for programme
   */
  get isNotEligibleYet() {
    if (!this.eligibilityStartAt) {
      return false
    }

    return isBefore(today(), this.eligibilityStartAt)
  }

  /**
   * Is no longer eligible for programme
   *
   * @returns {boolean} Is no longer eligible for programme
   */
  get isNoLongerEligible() {
    if (!this.eligibilityEndAt) {
      return false
    }

    return isAfter(today(), this.eligibilityEndAt)
  }

  /**
   * Has passed the programme’s year group or age limit
   *
   * For example, a child past Year 11 (and not clinically at risk) for flu,
   * or aged 25 or over for HPV. A child whose seasonal programme has ended
   * hasn’t aged out, as they may be eligible again next season.
   *
   * @returns {boolean} Has aged out of programme
   */
  get hasAgedOut() {
    if (!this.programme || !this.#agedOutAt) {
      return false
    }

    return isAfter(today(), this.#agedOutAt)
  }

  /**
   * Ineligible for programme
   *
   * @returns {boolean} Ineligible for programme
   */
  get isIneligible() {
    return this.isNotEligibleYet || this.isNoLongerEligible
  }

  /**
   * Get expanded description about ineligibility status
   *
   * @returns {PatientIneligibleStatus} Ineligibility description
   */
  get ineligibilityStatus() {
    switch (true) {
      case this.hasAgedOut:
        return PatientIneligibleStatus.AgedOut
      case this.isNoLongerEligible:
        return PatientIneligibleStatus.Expired
      default:
        return PatientIneligibleStatus.Pending
    }
  }

  /**
   * Get expanded description about ineligibility status
   *
   * @returns {string} Ineligibility description
   */
  get ineligibilityDescription() {
    switch (this.ineligibilityStatus) {
      case PatientIneligibleStatus.AgedOut:
        return `Eligible until ${this.formatted.agedOutAt}`
      case PatientIneligibleStatus.Expired:
        return `Programme ended on ${this.formatted.eligibilityEndAt}`
      default:
        return `Eligible from ${this.formatted.eligibilityStartAt}`
    }
  }

  /**
   * Get PSD instruction
   *
   * @returns {Instruction|undefined} PSD instruction
   */
  get instruction() {
    const instruction = this.patient?.instructions.find(
      (instruction) => instruction.programme_id === this.programme_id
    )

    return instruction && new Instruction(instruction, this.context)
  }

  /**
   * Get vaccination outcomes
   *
   * @returns {Array<Vaccination>|undefined} Vaccinations
   */
  get vaccinationOutcomes() {
    const vaccinationOutcomes = this.patient?.vaccinations.filter(
      ({ programme_id }) => programme_id === this.programme_id
    )

    if (this.programme.isSeasonal) {
      vaccinationOutcomes.filter(
        ({ academicYear }) => academicYear === this.academicYear
      )
    }

    return vaccinationOutcomes
  }

  /**
   * Get last vaccination outcome
   *
   * @returns {Vaccination|undefined} Vaccination
   */
  get lastVaccinationOutcome() {
    if (this.vaccinationOutcomes?.length > 0) {
      return this.vaccinationOutcomes.at(-1)
    }
  }

  /**
   * Get vaccinations given
   *
   * @returns {Array<Vaccination>|undefined} Vaccinations
   */
  get vaccinationsGiven() {
    return this.vaccinationOutcomes.filter(
      (vaccination) => vaccination.wasGiven
    )
  }

  /**
   * Get tetanus vaccinations given
   *
   * @returns {Array<Vaccination>|undefined} Vaccinations
   */
  get tetanusVaccinationsGiven() {
    return this.patient?.vaccinations
      .filter((vaccination) => vaccination.programme?.isTetanusVaccine)
      .filter((vaccination) => vaccination.wasGiven)
  }

  /**
   * Get other (non-NHS) vaccinations given
   *
   * @returns {Array<Vaccination>|undefined} Vaccinations
   */
  get otherVaccinationsGiven() {
    return this.patient?.vaccinations
      .filter((vaccination) => vaccination.programmeOther)
      .filter((vaccination) => vaccination.wasGiven)
  }

  /**
   * Get tetanus vaccinations
   *
   * @returns {Array<Vaccination>|undefined} Vaccinations
   */
  get tetanusVaccinations() {
    if (this.programme.type === ProgrammeType.TdIPV) {
      return [
        ...this.tetanusVaccinationsGiven,
        ...this.otherVaccinationsGiven
      ].sort((a, b) => getDateValueDifference(a.createdAt, b.createdAt))
    }
  }

  /**
   * Get last vaccination outcome
   *
   * @returns {Vaccination|undefined} Vaccination
   */
  get lastVaccinationGiven() {
    if (this.vaccinationsGiven?.length > 0) {
      return this.vaccinationsGiven.at(-1)
    }
  }

  /**
   * Get doses needed
   *
   * @returns {number} Doses needed
   */
  get dosesNeeded() {
    if (
      this.patient.isImmunocompromised &&
      this.programme.immunocompromisedSequence
    ) {
      return this.programme.immunocompromisedSequence.length
    }

    return this.programme.sequence.length
  }

  /**
   * Get doses remaining
   *
   * @returns {number} Doses remaining
   */
  get dosesRemaining() {
    if (this.vaccinationsGiven?.length > 0) {
      return this.dosesNeeded - this.vaccinationsGiven?.length
    }

    return this.dosesNeeded
  }

  /**
   * Get dose due (ordinal)
   *
   * @returns {number} Dose due (ordinal)
   */
  get doseDue() {
    switch (true) {
      case this.dosesNeeded === 3 && this.dosesRemaining === 1:
        return 3
      case this.dosesNeeded === 3 && this.dosesRemaining === 2:
      case this.dosesNeeded === 2 && this.dosesRemaining === 1:
        return 2
      case this.dosesNeeded === 3 && this.dosesRemaining === 3:
      case this.dosesNeeded === 2 && this.dosesRemaining === 2:
        return 1
      case this.dosesNeeded === 1 && this.dosesRemaining === 1:
      default:
        return 0
    }
  }

  /**
   * Get vaccination due
   *
   * @returns {PatientDueStatus} Vaccination due
   */
  get vaccinationDue() {
    return [
      PatientDueStatus.Only,
      PatientDueStatus.First,
      PatientDueStatus.Second,
      PatientDueStatus.Third
    ][this.doseDue]
  }

  /**
   * Get dose sequence code
   *
   * @returns {string} Dose sequence code
   */
  get sequence() {
    if (
      this.patient.isImmunocompromised &&
      this.programme.immunocompromisedSequence
    ) {
      return this.programme.immunocompromisedSequence[this.doseDue - 1]
    }

    return this.programme.sequence[this.doseDue - 1]
  }

  /**
   * Get other seasons for this programme
   *
   * @returns {Array<PatientProgramme>|undefined} - Other seasons for this programme
   */
  get otherSeasons() {
    if (this.programme.isSeasonal) {
      return Object.values(this.patient.programmes).filter(
        ({ programme, id }) =>
          this.programme.id === programme.id && this.id !== id
      )
    }
  }

  /**
   * Get the active season for this programme
   *
   * @returns {PatientProgramme} - Active season for this programme
   */
  get activeSeason() {
    return Object.values(this.patient.programmes).find(
      ({ programme, isActive }) =>
        this.programme.id === programme.id && isActive
    )
  }

  /**
   * Get all clinic appointments for this patient, for this programme
   *
   * @returns {Array<ClinicAppointment>} the clinic appointments this patient has/had for this programme
   */
  get appointments() {
    const appointments = ClinicAppointment.findAll(this.context).filter(
      (appointment) =>
        appointment.patient_uuid === this.patient_uuid &&
        appointment.selected_programme_ids.includes(this.programme_id)
    )

    return appointments
  }

  /**
   * Get valid replies
   *
   * @returns {Array<Reply>|undefined} Valid replies
   */
  get validReplies() {
    return this.patient?.replies
      .filter(
        ({ isValid, patientProgramme }) =>
          patientProgramme?.id === this.id && isValid
      )
      .sort((a, b) => getDateValueDifference(b.createdAt, a.createdAt))
  }

  /**
   * Get responses (consent requests that were delivered)
   *
   * @returns {Array<Reply>|undefined} Responses
   */
  get replies() {
    return this.validReplies?.filter((reply) => reply.isDelivered)
  }

  /**
   * Get responses with triage notes for consent health answers
   *
   * @returns {Array<Reply>|undefined} Responses with triage notes
   */
  get repliesWithTriageNotes() {
    return this.replies?.filter((response) => response.triageNote)
  }

  /**
   * Get every delivered response for this programme, including expired and
   * invalid ones, newest first
   *
   * Not all of these count towards consent, so use `replies` for that instead
   *
   * @returns {Array<Reply>|undefined} Delivered responses
   */
  get #allDeliveredReplies() {
    return this.patient?.replies
      .filter(
        (reply) => reply.patientProgramme.id === this.id && reply.isDelivered
      )
      .sort((a, b) => getDateValueDifference(b.createdAt, a.createdAt))
  }

  /**
   * Get responses that have been superseded by a newer response from the same
   * respondent, newest first
   *
   * They’re still valid, but no longer count towards consent, as only each
   * respondent’s latest response counts. Non-responses never count, so they
   * aren’t superseded
   *
   * @returns {Array<Reply>} Superseded responses
   */
  get supersededReplies() {
    const countingUuids = this.repliesCountingTowardsConsent.map(
      ({ uuid }) => uuid
    )
    const ignoredUuids = this.ignoredParentalReplies.map(({ uuid }) => uuid)

    return (this.replies ?? []).filter(
      (reply) =>
        reply.decision !== ReplyDecision.NoResponse &&
        !countingUuids.includes(reply.uuid) &&
        !ignoredUuids.includes(reply.uuid)
    )
  }

  /**
   * Has the child given their own response (after being assessed as Gillick
   * competent), which overrides any response from their parents?
   *
   * @returns {boolean} Child has given their own current response
   */
  get hasSelfConsentReply() {
    return (this.replies ?? []).some(
      ({ hasSelfConsent, decision }) =>
        hasSelfConsent && decision !== ReplyDecision.NoResponse
    )
  }

  /**
   * Get responses from parents (or anyone else other than the young person)
   * that don’t count towards consent, newest first, because either:
   * - consent isn’t sought from parents, or
   * - the child has given their own response, which overrides their parents’
   *
   * They’re still valid, but only the young person’s own responses count
   *
   * @returns {Array<Reply>} Ignored parental responses
   */
  get ignoredParentalReplies() {
    const parentalResponsesStillCount =
      this.usesParentalConsent && !this.hasSelfConsentReply
    if (parentalResponsesStillCount) {
      return []
    }

    return (this.replies ?? []).filter(({ hasSelfConsent }) => !hasSelfConsent)
  }

  /**
   * Get current responses, newest first: valid ones, other than those that
   * have been superseded or are from parents who aren’t asked for consent
   *
   * @returns {Array<Reply>} Current responses
   */
  get currentReplies() {
    const supersededUuids = this.supersededReplies.map(({ uuid }) => uuid)
    const ignoredUuids = this.ignoredParentalReplies.map(({ uuid }) => uuid)

    return (this.replies ?? []).filter(
      (reply) =>
        !supersededUuids.includes(reply.uuid) &&
        !ignoredUuids.includes(reply.uuid)
    )
  }

  /**
   * Get previous responses that no longer count towards consent, because they
   * were invalidated, have expired, have been superseded or are from parents
   * who aren’t asked for consent, newest first
   *
   * @returns {Array<Reply>} Previous responses
   */
  get previousReplies() {
    const supersededUuids = this.supersededReplies.map(({ uuid }) => uuid)
    const ignoredUuids = this.ignoredParentalReplies.map(({ uuid }) => uuid)

    return (this.#allDeliveredReplies ?? []).filter(
      (reply) =>
        reply.isInvalidated ||
        reply.hasExpired ||
        supersededUuids.includes(reply.uuid) ||
        ignoredUuids.includes(reply.uuid)
    )
  }

  /**
   * Get expired responses (not invalidated), with only the latest from each
   * respondent, earliest expiry first
   *
   * @returns {Array<Reply>} Expired responses
   */
  get expiredReplies() {
    const expiredReplies = (this.#allDeliveredReplies ?? []).filter(
      (reply) => reply.hasExpired && !reply.isInvalidated
    )

    return getLatestReplyFromEachRespondent(expiredReplies).sort((a, b) =>
      getDateValueDifference(a.expiresAt, b.expiresAt)
    )
  }

  /**
   * Get responses that count towards consent status: only the latest from
   * each respondent, and ignoring any that say nothing about consent, so they
   * can’t conflict with a response that does
   *
   * If consent isn’t sought from parents, or the child has given their own
   * response, only the young person’s own responses count
   *
   * @returns {Array<Reply>} Responses, newest first
   */
  get repliesCountingTowardsConsent() {
    const ignoredUuids = this.ignoredParentalReplies.map(({ uuid }) => uuid)
    const repliesWithDecision = (this.replies ?? []).filter(
      ({ decision, uuid }) =>
        decision !== ReplyDecision.NoResponse && !ignoredUuids.includes(uuid)
    )

    return getLatestReplyFromEachRespondent(repliesWithDecision)
  }

  /**
   * Get consent health answers
   *
   * @returns {object|undefined} Consent health answers
   */
  get consentHealthAnswers() {
    return getConsentHealthAnswers(this.repliesWithHealthAnswersThatCount)
  }

  /**
   * Get description of who gave answers to health questions, and when,
   * noting any answers that expire before the given session
   *
   * @param {Session} [session] - Session the answers are being looked at for
   * @returns {string|undefined} Health answers description
   */
  getHealthAnswersDescriptionForSession(session) {
    return getHealthAnswersDescription(
      this.repliesWithHealthAnswersThatCount,
      session
    )
  }

  /**
   * Get responses whose answers to the health questions count
   *
   * These are the responses that count towards consent, plus the answers in
   * any response replaced by a clinic booking from the same person, to the
   * questions the booking didn’t ask. When booking, a parent isn’t asked
   * questions they’ve already answered, so those earlier answers still count
   * (until that earlier response expires or is invalidated)
   *
   * @returns {Array<Reply>} Responses, newest first
   */
  get repliesWithHealthAnswersThatCount() {
    const replies = [...this.repliesCountingTowardsConsent]

    const bookingRepliesFromKnownContacts = replies.filter(
      (reply) => reply.clinicAppointment_uuid && reply.contactRelationship_uuid
    )
    for (const bookingReply of bookingRepliesFromKnownContacts) {
      const replacedReply = this.#getReplyReplacedByBooking(bookingReply)
      if (!replacedReply?.healthAnswers) {
        continue
      }

      const questionsInBooking =
        bookingReply.clinicAppointment?.getHealthQuestionsForProgramme(
          this.programme
        ) ?? {}
      const answersFromBooking = bookingReply.healthAnswers ?? {}
      const answersToQuestionsNotAskedInBooking = Object.entries(
        replacedReply.healthAnswers
      ).filter(
        ([question]) =>
          question in questionsInBooking && !(question in answersFromBooking)
      )
      if (answersToQuestionsNotAskedInBooking.length === 0) {
        continue
      }

      // Keep only those answers, so we don’t show any the booking replaced
      replies.push(
        new Reply(
          {
            ...replacedReply,
            healthAnswers: Object.fromEntries(
              answersToQuestionsNotAskedInBooking
            )
          },
          this.context
        )
      )
    }

    return replies.sort((a, b) =>
      getDateValueDifference(b.createdAt, a.createdAt)
    )
  }

  /**
   * Get the latest response that a clinic booking replaced, given before the
   * booking by the same person
   *
   * @param {Reply} bookingReply - Response given by booking a clinic appointment
   * @returns {Reply|undefined} Replaced response
   */
  #getReplyReplacedByBooking(bookingReply) {
    // Responses are newest first, so the first earlier one is the latest
    return (this.replies ?? []).find(
      (reply) =>
        reply !== bookingReply &&
        reply.respondent === bookingReply.respondent &&
        reply.decision !== ReplyDecision.NoResponse &&
        new Date(reply.createdAt) < new Date(bookingReply.createdAt)
    )
  }

  /**
   * At least one answer in consent health answers needs triage
   *
   * @returns {number} Number of answers needing triage
   */
  get answersNeedingTriageCount() {
    return countAnswersNeedingTriage(this.consentHealthAnswers)
  }

  /**
   * Get consent refusal reasons (from replies)
   *
   * @returns {object|boolean} Consent refusal reasons
   */
  get consentRefusalReasons() {
    return getConsentRefusalReasons(this.repliesCountingTowardsConsent)
  }

  /**
   * Get names of contacts who have requested a follow up
   *
   * @returns {Array<string>|undefined} Contact names and relationships
   */
  get contactsRequestingFollowUp() {
    if (this.replies) {
      return this.repliesCountingTowardsConsent
        .filter((reply) => reply.hasDeclinedConsent)
        .flatMap((reply) => reply.contactRelationship.fullNameAndRelationship)
    }
  }

  /**
   * Has every contact given consent for an injected vaccine?
   *
   * Some contacts may give consent for the nasal spray, but also given consent
   * for the injection as an alternative
   *
   * @returns {boolean|undefined} Consent given for an injected vaccine
   */
  get hasConsentForInjection() {
    return this.repliesCountingTowardsConsent.every(
      ({ hasConsentForInjection }) => hasConsentForInjection
    )
  }

  /**
   * Has any contact given consent only for an injected vaccine?
   *
   * If so, only the injected vaccine can be given, even if other contacts
   * prefer the nasal spray. We need this so that we don’t offer multiple
   * triage outcomes if consent has only been given for the injected vaccine
   *
   * @returns {boolean|undefined} Consent given for an injected vaccine
   */
  get hasConsentForAlternativeInjectionOnly() {
    return this.repliesCountingTowardsConsent.some(
      ({ decision }) => decision === ReplyDecision.OnlyAlternativeInjection
    )
  }

  /**
   * Consent has been given
   *
   * @returns {boolean} Consent has been given
   */
  get consentGiven() {
    return [
      ConsentStatus.Given,
      ConsentStatus.GivenForAlternativeInjection,
      ConsentStatus.GivenForIntranasal
    ].includes(this.consent)
  }

  /**
   * Get date of last consent given response
   *
   * @returns {Date|undefined} Date of last consent given response
   */
  get consentGivenDate() {
    // Replies are sorted newest first, so take the first reply giving consent
    const reply = this.repliesCountingTowardsConsent.find(({ decision }) =>
      [
        ReplyDecision.Given,
        ReplyDecision.OnlyAlternativeInjection,
        ReplyDecision.OnlyMenACWY,
        ReplyDecision.OnlyTdIPV
      ].includes(decision)
    )

    return reply && new Date(reply.createdAt)
  }

  /**
   * Get screen statuses for vaccination method(s) consented to
   *
   * @returns {Array<ScreenStatus>} Screen statuses
   */
  get screenStatusesForConsentMethod() {
    return getScreenStatusesForConsentMethod(
      this.programme,
      this.repliesCountingTowardsConsent
    )
  }

  /**
   * Get the screen statuses that a PSD can be given with in a session, based on the
   * session’s PSD settings
   *
   * @param {Session} [session] - Session the child is being triaged for
   * @returns {Array<ScreenStatus>} Screen statuses a PSD can be given with
   */
  getPsdScreenStatusesForSession(session) {
    return getScreenStatusesForPsd(
      this.screenStatusesForConsentMethod,
      this.programme_id,
      session
    )
  }

  /**
   * Get vaccination criteria consented to use if safe to vaccinate
   *
   * @returns {ScreenVaccineCriteria|boolean} Criteria
   */
  get screenVaccineCriteria() {
    return getScreenVaccineCriteria(
      this.programme,
      this.repliesCountingTowardsConsent
    )
  }

  /**
   * Get vaccine to administer (or was administered) in this patient session
   *
   * For all programmes besides flu, this will be an injection.
   * For the flu programme, this depends on consent responses
   *
   * @returns {Vaccine|undefined} Vaccine method
   */
  get vaccine() {
    const standardVaccine = this.programme?.vaccines.find((vaccine) => vaccine)
    const alternativeVaccine = this.programme?.alternativeVaccine

    // Need consent response before we can determine the chosen method
    if (!this.consentGiven) {
      return
    }

    // If no alternative, can only have been the standard vaccine
    if (!this.programme?.alternativeVaccine) {
      return standardVaccine
    }

    // Administered vaccine was the alternative
    if (this.lastPatientSession?.hasAlternativeVaccine) {
      return alternativeVaccine
    }

    // Gelatine-free MMR vaccine requested
    const hasRequestedGelatineFree = this.repliesCountingTowardsConsent.some(
      ({ hasConsentForGelatineFreeVaccineOnly }) =>
        hasConsentForGelatineFreeVaccineOnly
    )
    if (hasRequestedGelatineFree) {
      return alternativeVaccine
    }

    // Return vaccine based on consent (and triage) outcomes
    const hasScreenedForInjection =
      this.screen &&
      [
        ScreenStatus.VaccinateAlternativeFluInjectionOnly,
        ScreenStatus.VaccinateAlternativeMMRInjectionOnly
      ].includes(String(this.screen))

    return this.hasConsentForAlternativeInjectionOnly || hasScreenedForInjection
      ? alternativeVaccine // Injection
      : standardVaccine // Nasal
  }

  /**
   * Get vaccine to administer (or was administered) for this programme
   *
   * For all programmes besides flu, this will be an injection.
   * For the flu programme, this depends on consent responses
   *
   * @returns {RecordVaccineCriteria|undefined} Vaccination method
   */
  get vaccineCriteria() {
    // If no programme does not offer alternatives, don’t return a method
    if (!this.programme?.alternativeVaccine) {
      return
    }

    // Need consent response(s) before we can determine the chosen method
    if (!this.consentGiven) {
      return
    }

    if (this.programme.type === ProgrammeType.Flu) {
      if (
        this.consent === ConsentStatus.GivenForIntranasal ||
        this.screen === ScreenStatus.VaccinateIntranasalOnly
      ) {
        return RecordVaccineCriteria.IntranasalOnly
      }

      if (
        this.consent === ConsentStatus.GivenForAlternativeInjection ||
        this.screen === ScreenStatus.VaccinateAlternativeFluInjectionOnly
      ) {
        return RecordVaccineCriteria.AlternativeFluInjectionOnly
      }

      return RecordVaccineCriteria.IntranasalPreferred
    }

    if (this.programme.type === ProgrammeType.MMR) {
      if (
        this.consent === ConsentStatus.GivenForAlternativeInjection ||
        this.screen === ScreenStatus.VaccinateAlternativeMMRInjectionOnly
      ) {
        return RecordVaccineCriteria.AlternativeMMRInjectionOnly
      }

      return RecordVaccineCriteria.NoMMRPreference
    }
  }

  /**
   * Can the injected vaccine be given instead of the nasal spray
   *
   * Only programmes with a nasal spray (flu) have an alternative to fall back
   * to when the child isn’t ready for it. For MMR, consent to the alternative
   * (gelatine-free) vaccine means it’s the only vaccine that can be given.
   *
   * @returns {boolean|undefined} Injected vaccine can be given instead
   */
  get canGiveInjectionInsteadOfNasalSpray() {
    if (!this.programme?.hasIntranasalVaccine) {
      return false
    }

    const hasScreenedForNasalOnly =
      this.screen === ScreenStatus.VaccinateIntranasalOnly

    return (
      this.hasConsentForInjection &&
      !this.hasConsentForAlternativeInjectionOnly &&
      !hasScreenedForNasalOnly
    )
  }

  /**
   * Get consent status
   *
   * @returns {ConsentStatus|PatientStatus} Consent status
   */
  get consent() {
    return getConsentStatus(this)
  }

  /**
   * Get expanded description about consent status
   *
   * @returns {string} Consent description
   */
  get consentDescription() {
    return getConsentStatusDescription(this)
  }

  /**
   * Get patient consent status
   *
   * @returns {PatientConsentStatus|undefined} Patient consent status
   */
  get patientConsent() {
    return getPatientConsentStatus(this)
  }

  /**
   * Get patient triage status
   *
   * @returns {PatientTriageStatus|undefined} Patient triage status
   */
  get patientTriage() {
    return getPatientTriageStatus(this)
  }

  /**
   * Get screening status
   *
   * @returns {ScreenStatus|boolean} Screening status
   */
  get screen() {
    return getScreenStatus(this)
  }

  /**
   * Get expanded description about screening status
   *
   * @returns {string} Screen description
   */
  get screenDescription() {
    return getScreenStatusDescription(this)
  }

  /**
   * Get patient deferred status
   *
   * @returns {PatientDeferredStatus|undefined} Patient deferred status
   */
  get patientDeferred() {
    return getPatientDeferredStatus(this)
  }

  /**
   * Get expanded description about deferred status
   *
   * @returns {string|undefined} Deferred description
   */
  get deferredDescription() {
    return getPatientDeferredDescription(this)
  }

  /**
   * Get patient refused status
   *
   * @returns {PatientRefusedStatus|undefined} Patient refused status
   */
  get patientRefused() {
    return getPatientRefusedStatus(this)
  }

  /**
   * Can apply bulk instruction
   *
   * @returns {boolean} Can apply bulk instruction
   */
  get canBulkInstruct() {
    return (
      this.status === PatientStatus.Due &&
      this.instructionStatus === InstructionStatus.Needed
    )
  }

  /**
   * Get instruction status
   *
   * @returns {InstructionStatus|undefined} Instruction status
   */
  get instructionStatus() {
    return getInstructionStatus(this)
  }

  /**
   * Patient has PSD instruction
   *
   * @returns {boolean} Patient has PSD instruction
   */
  get hasInstruction() {
    return this.instructionStatus === InstructionStatus.Given
  }

  /**
   * Get vaccination (session) outcome
   *
   * @returns {VaccinationOutcome|undefined} Vaccination (session) outcome
   */
  get outcome() {
    return getVaccinationOutcome(this)
  }

  /**
   * Get patient vaccinated status
   *
   * @returns {PatientVaccinatedStatus|undefined} Patient vaccinated status
   */
  get patientVaccinated() {
    return getPatientVaccinatedStatus(this)
  }

  /**
   * Is vaccinated
   *
   * @returns {boolean} Is vaccinated
   */
  get isVaccinated() {
    return this.status === PatientStatus.Vaccinated
  }

  /**
   * Can record vaccination
   *
   * @returns {boolean} Can record vaccination
   */
  get canRecordVaccination() {
    if (this.isIneligible) {
      return false
    }

    if (this.isVaccinated) {
      return false
    }

    return this.isActive
  }

  /**
   * Can record vaccination within a session
   *
   * @returns {boolean} Can record vaccination within a session
   */
  get canRecordVaccinationInSession() {
    return (
      this.canRecordVaccination &&
      [
        PatientStatus.Due,
        PatientStatus.SelfConsent,
        PatientStatus.Deferred
      ].includes(this.status)
    )
  }

  /**
   * Get status
   *
   * @returns {PatientStatus} Status
   */
  get status() {
    return getPatientStatus(this)
  }

  /**
   * Get status colour name
   *
   * @returns {string} Colour name
   */
  get statusColour() {
    return getPatientStatusProperties(this.status, this.vaccinationDue).colour
  }

  /**
   * Get expanded description about patient status
   *
   * @returns {string|undefined} Report description
   */
  get statusDescription() {
    return getPatientStatusDescription(this)
  }

  /**
   * Get explanatory notes
   *
   * @returns {string} Explanatory notes
   */
  get statusNotes() {
    switch (this.status) {
      case PatientStatus.Ineligible:
        return this.ineligibilityDescription
      case PatientStatus.Vaccinated:
        return `Vaccinated on ${this.lastVaccinationGiven.formatted.administeredAt_date}`
      case PatientStatus.Triage:
        return this.patientTriage
      case PatientStatus.Due:
        return this.vaccineCriteria
      case PatientStatus.Deferred:
        return this.lastVaccinationOutcome
          ? `${this.patientDeferred} on ${this.lastVaccinationOutcome.formatted.administeredAt_date}`
          : this.patientDeferred
      case PatientStatus.Refused: {
        if (
          this.patientRefused === PatientRefusedStatus.Refusal &&
          this.lastPatientSession?.isVaccinationWantedOutsideSchool
        ) {
          return 'Do not vaccinate in school'
        }

        return this.patientRefused
      }
      case PatientStatus.Consent:
        return this.patientConsent
    }
  }

  /**
   * Get formatted values
   *
   * @returns {object} Formatted values
   */
  get formatted() {
    return new Proxy(
      {},
      {
        get: (_target, prop) => {
          const getStatusTag = () =>
            formatTag(
              getPatientStatusProperties(this.status, this.vaccinationDue)
            )

          switch (prop) {
            case 'doseDue':
              return ordinal(this.doseDue)
            case 'eligibilityStartAt':
              return formatDate(this.eligibilityStartAt, { dateStyle: 'long' })
            case 'eligibilityEndAt':
              return formatDate(this.eligibilityEndAt, { dateStyle: 'long' })
            case 'agedOutAt':
              return formatDate(this.#agedOutAt, { dateStyle: 'long' })
            case 'vaccineCriteria':
              return formatVaccineCriteria(this.vaccineCriteria)
            case 'status':
              return getStatusTag()
            case 'statusWithNotes':
              return formatWithSecondaryText(
                getStatusTag(),
                this.statusNotes,
                false
              )
            case 'consentGivenDate':
              return (
                this.consentGivenDate &&
                formatProgrammeStatus(
                  this.programme,
                  false,
                  formatDate(this.consentGivenDate, { dateStyle: 'long' })
                )
              )
            case 'programmeStatus':
              return formatProgrammeStatus(
                this.programme,
                getPatientStatusProperties(this.status, this.vaccinationDue),
                this.statusNotes
              )
            case 'clinicStatus':
              return (
                this.clinicStatus &&
                formatProgrammeStatus(
                  this.programme,
                  getPatientClinicStatusProperties(this.clinicStatus)
                )
              )
            case 'schoolStatus':
              return formatProgrammeStatus(
                this.programme,
                getPatientSchoolStatusProperties(this.schoolStatus),
                this.schoolStatus === PatientSchoolStatus.Ready &&
                  this.consentGivenDate
                  ? `Consent given ${formatDate(this.consentGivenDate, { dateStyle: 'long' })}`
                  : undefined
              )
            case 'instructionStatus': {
              const status = this.instructionStatus

              let note
              if (status === InstructionStatus.Needed) {
                note = this.status
              } else if (this.programme.type === ProgrammeType.Flu) {
                // A flu PSD only lets an HCA give the child the vaccine they’re due,
                // so say which method that is
                note = `${this.vaccine.method} only`
              }

              return formatProgrammeStatus(
                this.programme,
                getInstructionStatusProperties(status),
                note
              )
            }
            default:
              return undefined
          }
        }
      }
    )
  }

  /**
   * Get URI
   *
   * @returns {string} URI
   */
  get uri() {
    return `/patients/${this.patient_uuid}/programmes/${this.id}`
  }

  /**
   * Give PSD instruction
   *
   * @param {Partial<Instruction>} instruction - Instruction
   */
  giveInstruction(instruction) {
    this.patient?.addInstruction(instruction)

    this.patient?.addEvent({
      name: activity.psd.added,
      createdAt: instruction.createdAt,
      createdBy_uid: instruction.createdBy_uid,
      programme_ids: [this.programme_id]
    })
  }

  /**
   * Record triage
   *
   * @param {Partial<AuditEvent>} event - Event
   */
  recordTriage(event) {
    this.patient?.addEvent({
      name: activity.triage.decision(event),
      note: event.note,
      type: AuditEventType.ProgrammeNote,
      status: event.status,
      statusInvalidAt_: event.statusInvalidAt_,
      createdAt: event.createdAt,
      createdBy_uid: event.createdBy_uid,
      programme_ids: [this.programme_id]
    })

    let messageTemplate
    switch (event.status) {
      case ScreenStatus.DelayVaccination:
        messageTemplate = 'triage-delay-vaccination'
        break
      case ScreenStatus.DoNotVaccinate:
        messageTemplate = 'triage-do-not-vaccinate'
        break
      case ScreenStatus.InvitedToClinic:
        messageTemplate = 'triage-invite-to-clinic'
        break
      default:
        messageTemplate = 'triage-vaccinate'
    }

    if (this.patient?.contactRelationships) {
      for (const contactRelationship of this.patient.contactRelationships) {
        this.patient?.addEvent({
          name: activity.notify[messageTemplate](contactRelationship),
          messageRecipient: contactRelationship,
          messageTemplate,
          createdAt: event.createdAt,
          patient_uuid: this.patient.uuid,
          programme_ids: [this.programme_id]
        })
      }
    }
  }
}

PatientProgramme.relate('patient_uuid', () => Patient, 'patient')
PatientProgramme.relate('programme_id', () => Programme, 'programme')

/**
 * @import { PatientTriageStatus, PatientVaccinatedStatus } from '../enums.js'
 * @import { PatientSession, Vaccine } from '../models.js'
 * @import { BaseModelOptions } from './base.js'
 * @import { ConsentRequestNeeds } from '../utils/patient-programme.js'
 */
