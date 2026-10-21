import { fakerEN_GB as faker } from '@faker-js/faker'
import { isAfter, isBefore } from 'date-fns'

import activity from '../datasets/activity.js'
import programmesData from '../datasets/programmes.js'
import {
  Adjustment,
  AuditEventType,
  ClinicAttendanceType,
  Impairment,
  NoticeType,
  PatientClinicStatus,
  SessionStatus,
  SessionType,
  VaccinationOutcome,
  VaccinationSource
} from '../enums.js'
import {
  AuditEvent,
  Child,
  ClinicAppointment,
  ContactRelationship,
  Instruction,
  Move,
  PatientProgramme,
  PatientSession,
  Reply,
  School,
  Session,
  Vaccination
} from '../models.js'
import { getUpdatedFields } from '../utils/audit-event.js'
import {
  formatDate,
  getAllAcademicYears,
  getCurrentAcademicYear,
  getDateValueDifference,
  removeDays,
  today
} from '../utils/date.js'
import { tokenize } from '../utils/object.js'
import {
  ConjunctionType,
  programmeNamesListForSentence
} from '../utils/programme.js'
import { getPreferredNames } from '../utils/reply.js'
import {
  formatLink,
  formatLinkWithSecondaryText,
  formatList,
  formatNhsNumber,
  formatOther,
  formatWithSecondaryText,
  stringToArray,
  stringToBoolean
} from '../utils/string.js'

/**
 * @typedef {ChildOptions & object} PatientOptions
 * @property {string} [nhsn] - NHS number
 * @property {boolean} [isInvalid] - Flagged as invalid
 * @property {boolean} [isSensitive] - Flagged as sensitive
 * @property {object} [address] - Address
 * @property {Partial<Child>} [pendingChanges] - Pending changes to record values
 * @property {ArchiveRecordReason} [archiveReason] - Archival reason
 * @property {string} [archiveReasonOther] - Other archival reason
 * @property {Date} [lastSearchedAt] - Date last searched for in Imms API
 * @property {Date} [searchRequestedAt] - Date search in Imms API requested
 * @property {string} [designVariant] - Design variant to show (prototype only)
 * @property {Array<object>} [sessionsCardRows] - Faked sessions card rows (prototype only)
 * @property {Array<AuditEvent>} [events] - Events
 * @property {Array<Instruction>} [instructions] - PSD instruction UUIDs
 * @property {Array<string>} [clinicProgramme_ids] - Clinic programme invitations
 * @property {Array<string>} [contact_uuids] - Contact UUIDs
 * @property {Array<string>} [patientSession_uuids] - Patient session UUIDs
 * @property {Array<string>} [reply_uuids] - Reply UUIDs
 * @property {Array<string>} [vaccination_uuids] - Vaccination UUIDs
 */

/**
 * @class Patient record
 * @augments Child
 */
export class Patient extends Child {
  static contextKey = 'patients'
  static identifierKey = 'uuid'
  static ns = 'patient'

  /**
   * @param {PatientOptions} options - Options
   * @param {object} [context] - Context
   */
  constructor(options, context) {
    super(options, context)

    const isInvalid = stringToBoolean(options?.isInvalid)
    const isSensitive = stringToBoolean(options?.isSensitive)

    this.nhsn = options?.nhsn || this.nhsNumber
    this.isInvalid = isInvalid
    this.isSensitive = isSensitive
    this.address =
      !isSensitive && options?.address ? options.address : undefined
    this.archiveReason = options?.archiveReason
    this.archiveReasonOther = options?.archiveReasonOther
    this.pendingChanges = options?.pendingChanges || {}
    this.lastSearchedAt = options?.lastSearchedAt
      ? new Date(options.lastSearchedAt)
      : undefined
    this.searchRequestedAt = options?.searchRequestedAt
      ? new Date(options.searchRequestedAt)
      : undefined
    // Scaffolding: prototype-only flag to show a design variant on a page
    this.designVariant = options?.designVariant
    // Scaffolding: prototype-only rows that fake the sessions card (case 8)
    this.sessionsCardRows = options?.sessionsCardRows

    this.events = options?.events || []
    this.instructions = options?.instructions || []
    this.clinicProgramme_ids = stringToArray(options?.clinicProgramme_ids)
    this.contactRelationship_uuids = stringToArray(
      options?.contactRelationship_uuids
    )
    this.patientSession_uuids = stringToArray(options?.patientSession_uuids)
    this.reply_uuids = stringToArray(options?.reply_uuids)
    this.vaccination_uuids = stringToArray(options?.vaccination_uuids)
  }

  /**
   * Get NHS number
   *
   * @returns {string} NHS Number
   */
  get nhsNumber() {
    const nhsn = '999#######'.replace(/#+/g, (m) =>
      faker.string.numeric(m.length)
    )
    const temporaryNhsn = faker.string.alpha(10)

    // 5% of records don’t have an NHS number
    const hasNhsNumber = faker.helpers.maybe(() => true, { probability: 0.95 })

    return hasNhsNumber ? nhsn : temporaryNhsn
  }

  /**
   * Has missing NHS number
   *
   * @returns {boolean} Has missing NHS number
   */
  get hasMissingNhsNumber() {
    return !this.nhsn.match(/^\d{10}$/)
  }

  /**
   * Has contact details
   *
   * @returns {boolean} Has contact details
   */
  get hasContactDetails() {
    return this.contactRelationships.some(
      (contactRelationship) => contactRelationship.hasContactDetails
    )
  }

  /**
   * Needs reasonable adjustments(s)
   *
   * @returns {boolean} Needs reasonable adjustments(s)
   */
  get hasAdjustment() {
    switch (this.adjustments.length) {
      case 0:
        return false
      case 1:
        return this.adjustments.at(0) !== Adjustment.None
      default:
        return true
    }
  }

  /**
   * Has impairment(s)
   *
   * @returns {boolean} Has impairment(s)
   */
  get hasImpairment() {
    switch (this.impairments.length) {
      case 0:
        return false
      case 1:
        return this.impairments.at(0) !== Impairment.None
      default:
        return true
    }
  }

  /**
   * When uploaded presents as a new record
   *
   * Use the presence of a second contact and no pending changes as a proxy
   *
   * @returns {boolean} Is a new patient record
   */
  get isNewUpload() {
    return this.contactRelationships[1] !== undefined && !this.hasPendingChanges
  }

  /**
   * When uploaded presents as a matching record
   *
   * Use the absence of a second contact and pending changes as a proxy
   *
   * @returns {boolean} Is a new patient record
   */
  get hasMatchingUpload() {
    return !this.contactRelationships[1] && !this.hasPendingChanges
  }

  /**
   * Get full name, formatted as LASTNAME, Firstname
   *
   * @returns {string} Full name
   */
  get fullName() {
    return [this.lastName.toUpperCase(), this.firstName].join(', ')
  }

  /**
   * Get preferred names (from replies)
   *
   * @returns {string|boolean} Full name
   */
  get preferredNames() {
    return getPreferredNames(this.replies)
  }

  /**
   * Get contacts (from record and replies)
   *
   * @returns {Array<ContactRelationship>} Contacts
   */
  get contactRelationships() {
    const contactRelationships =
      this.contactRelationshipsExcludingClinicBookings

    // Add anyone who booked a clinic appointment who isn’t already a contact
    // (and only once, as a booking gives a reply for each programme)
    const clinicBookingContactRelationships = this.replies
      .filter(({ clinicAppointment_uuid }) => clinicAppointment_uuid)
      .map(({ contactRelationship }) => contactRelationship)
    for (const bookingContactRelationship of clinicBookingContactRelationships) {
      const isAlreadyAContact = contactRelationships.some(
        (contactRelationship) =>
          contactRelationship.isSamePersonAs(bookingContactRelationship)
      )
      if (!isAlreadyAContact) {
        contactRelationships.push(bookingContactRelationship)
      }
    }

    return contactRelationships
  }

  /**
   * Get contacts from the child’s record and from consent replies, but not
   * from clinic bookings
   *
   * A clinic booking keeps its own copy of the contact details given when
   * booking, so we use these to find whether the person who booked is one of
   * these contacts
   *
   * @returns {Array<ContactRelationship>} Contacts
   */
  get contactRelationshipsExcludingClinicBookings() {
    return this.allContactRelationshipsExcludingClinicBookings.filter(
      (contactRelationship) => !contactRelationship.isArchived
    )
  }

  /**
   * Get contacts that have not been archived
   *
   * @returns {Array<ContactRelationship>} Contacts
   */
  get activeContactRelationships() {
    return this.allContactRelationshipsExcludingClinicBookings.filter(
      (contactRelationship) => !contactRelationship.isArchived
    )
  }

  /**
   * Get contacts that have been archived
   *
   * @returns {Array<ContactRelationship>} Contacts
   */
  get archivedContactRelationships() {
    return this.allContactRelationshipsExcludingClinicBookings.filter(
      (contactRelationship) => contactRelationship.isArchived
    )
  }

  /**
   * Get contacts from the child’s record and from consent replies, including
   * those that have been archived
   *
   * @returns {Array<ContactRelationship>} Contacts
   */
  get allContactRelationshipsExcludingClinicBookings() {
    const contactRelationships = new Map()

    // Skip any contacts that no longer exist
    for (const uuid of this.contactRelationship_uuids) {
      const contactRelationship = ContactRelationship.findOne(
        uuid,
        this.context
      )
      if (contactRelationship) {
        contactRelationships.set(uuid, contactRelationship)
      }
    }

    // Add any new contacts found in consent replies
    this.repliesExcludingClinicBookings
      .filter(({ hasSelfConsent }) => !hasSelfConsent)
      .filter(({ contactRelationship }) => contactRelationship)
      .forEach(({ contactRelationship }) => {
        contactRelationships.set(
          contactRelationship.uuid,
          new ContactRelationship(contactRelationship, this.context)
        )
      })

    return [...contactRelationships.values()]
  }

  /**
   * Get child record events
   *
   * @returns {Array<AuditEvent>} Child record events
   */
  get recordEvents() {
    const recordEvents = []

    recordEvents.push(
      new AuditEvent({
        type: AuditEventType.Record,
        name: 'Child record imported',
        createdAt: new Date('2025-08-01T12:00:00')
      })
    )

    if (this.isSensitive) {
      recordEvents.push(
        new AuditEvent({
          type: AuditEventType.Record,
          name: 'Record flagged as sensitive',
          createdAt: new Date('2025-08-01T12:00:00')
        })
      )
    }

    let move
    if (this.context.moves) {
      move = Move.findAll(this.context).find(
        (move) => move.patient_uuid === this.uuid && move.isVisibleToTeam
      )
    }

    if (move) {
      recordEvents.push(
        new AuditEvent({
          type: AuditEventType.Record,
          // Fake it to make it look like school move has already occurred
          name: `Moved from ${move.formatted.to_urn} to ${move.formatted.from_urn}`,
          createdAt: move.createdAt
        })
      )
    }

    return recordEvents
  }

  /**
   * Get audit events
   *
   * @returns {Array<AuditEvent>} Audit events
   */
  get auditEvents() {
    const events = [...this.events, ...this.recordEvents]

    return events
      .map((auditEvent) => new AuditEvent(auditEvent, this.context))
      .filter(({ type }) =>
        [AuditEventType.Record, AuditEventType.RecordNote].includes(type)
      )
      .sort((a, b) => getDateValueDifference(b.createdAt, a.createdAt))
  }

  /**
   * Get audit events grouped by date
   *
   * @returns {object} Audit events grouped by date
   */
  get auditEventLog() {
    const auditEvents = this.auditEvents.sort((a, b) =>
      getDateValueDifference(b.createdAt, a.createdAt)
    )

    return Object.groupBy(auditEvents, (auditEvent) => {
      return auditEvent.formatted.createdAt
    })
  }

  /**
   * Get all notices
   *
   * @returns {Array<AuditEvent>} Notice events
   */
  get notices() {
    return this.events
      .map((event) => new AuditEvent(event))
      .filter((event) => event.type === AuditEventType.Notice)
  }

  /**
   * Get most recent notice
   *
   * @returns {AuditEvent} Notice event
   */
  get notice() {
    return this.notices && this.notices[0]
  }

  /**
   * Get patient programmes
   *
   * @returns {Record<string, PatientProgramme>} Patient programmes
   */
  get programmes() {
    /** @type {Record<string, PatientProgramme>} */
    const programmes = {}

    for (const programme of Object.values(programmesData).filter(
      (programme) => !programme.isHidden
    )) {
      if (programme.isSeasonal) {
        for (const academicYear of getAllAcademicYears()) {
          const previousPatientProgramme = new PatientProgramme(
            {
              academicYear,
              patient_uuid: this.uuid,
              programme_id: programme.id
            },
            this.context
          )

          programmes[previousPatientProgramme.id] = previousPatientProgramme
        }
      } else {
        const patientProgramme = new PatientProgramme(
          {
            academicYear: getCurrentAcademicYear(),
            patient_uuid: this.uuid,
            programme_id: programme.id
          },
          this.context
        )

        // Patient invited to clinic if invitation sent
        patientProgramme.wasInvitedToClinic = this.clinicProgramme_ids.includes(
          programme.id
        )

        programmes[patientProgramme.id] = patientProgramme
      }
    }

    return programmes
  }

  /**
   * Get active patient programmes
   *
   * @returns {Record<string, PatientProgramme>} Active patient programmes
   */
  get activeProgrammes() {
    return Object.fromEntries(
      Object.entries(this.programmes).filter(
        ([, programme]) => programme.isActive
      )
    )
  }

  /**
   * Is the child outside the SAIS team’s cohort for every programme this
   * academic year?
   *
   * These children are hidden from the Children page by default, but can
   * still be found and vaccinated.
   *
   * @returns {boolean} Is outside SAIS cohort
   */
  get isOutsideSaisCohort() {
    return Object.values(this.programmes)
      .filter((patientProgramme) => patientProgramme.isActive)
      .every((patientProgramme) => !patientProgramme.isInSaisCohort)
  }

  /**
   * Get IDs of programmes for which this child can be invited to clinic
   *
   * @returns {Array<string>} Programme IDs for which child is clinic ready
   */
  get clinicReadyProgramme_ids() {
    return Object.values(this.programmes)
      .filter(({ clinicStatus }) => clinicStatus === PatientClinicStatus.Ready)
      .map(({ programme_id }) => programme_id)
  }

  /**
   * Get IDs of programmes for which this child can be added to a home visit
   *
   * @returns {Array<string>} Programme IDs for which child is home visit ready
   */
  get homeVisitReadyProgramme_ids() {
    return Object.values(this.programmes)
      .filter(({ canVaccinateAtClinic }) => canVaccinateAtClinic)
      .map(({ programme_id }) => programme_id)
  }

  /**
   * Get replies, including those given by booking clinic appointments
   *
   * @returns {Array<Reply>} Replies
   */
  get replies() {
    const clinicBookingReplies = this.appointments.flatMap(
      (appointment) => appointment.replies
    )

    return [...this.repliesExcludingClinicBookings, ...clinicBookingReplies]
  }

  /**
   * Get replies stored with the child, so not those given by booking clinic
   * appointments
   *
   * @returns {Array<Reply>} Replies
   */
  get repliesExcludingClinicBookings() {
    return this.reply_uuids
      .map((uuid) => Reply.findOne(uuid, this.context))
      .filter((reply) => reply?.patient_uuid === this.uuid)
  }

  /**
   * Get clinic appointments
   *
   * @returns {Array<ClinicAppointment>} Appointments
   */
  get appointments() {
    return ClinicAppointment.findAll(this.context).filter(
      (appointment) => appointment?.patient_uuid === this.uuid
    )
  }

  /**
   * Get patient sessions
   *
   * @returns {Array<PatientSession>} Patient sessions
   */
  get patientSessions() {
    if (this.context?.patientSessions && this.patientSession_uuids) {
      return this.patientSession_uuids
        .map((uuid) => PatientSession.findOne(uuid, this.context))
        .sort((a, b) => getDateValueDifference(b.createdAt, a.createdAt))
    }

    return []
  }

  /**
   * Get vaccinations recorded in service
   *
   * @returns {Array<Vaccination>} Vaccinations recorded in service
   */
  get recordedVaccinations() {
    if (this.context?.vaccinations && this.vaccination_uuids) {
      return this.vaccination_uuids.map(
        (uuid) =>
          new Vaccination(this.context?.vaccinations[uuid], this.context)
      )
    }

    return []
  }

  /**
   * Get vaccinations recorded off service
   *
   * @returns {Array<Vaccination>} Vaccinations recorded off service
   */
  get importedVaccinations() {
    return Vaccination.findAll(this.context).filter(
      (vaccination) =>
        vaccination.patient_uuid === this.uuid &&
        vaccination.source !== VaccinationSource.Service
    )
  }

  /**
   * Get all vaccinations
   *
   * @returns {Array<Vaccination>} All vaccinations
   */
  get vaccinations() {
    return [...this.recordedVaccinations, ...this.importedVaccinations]
  }

  /**
   * Record is archived
   *
   * @returns {boolean} Record is archived
   */
  get isArchived() {
    return this.archiveReason !== undefined
  }

  /**
   * Has pending changes
   *
   * @returns {boolean} Has pending changes
   */
  get hasPendingChanges() {
    return Object.keys(this.pendingChanges).length > 0
  }

  /**
   * Get formatted links
   *
   * @returns {object} Formatted links
   */
  get link() {
    return {
      fullName: formatLink(this.uri, this.fullName),
      fullNameAndNhsn: formatLinkWithSecondaryText(
        this.uri,
        this.fullName,
        this.formatted.nhsn || 'Missing NHS number'
      )
    }
  }

  /**
   * Get formatted summary
   *
   * @returns {object} Formatted summaries
   */
  get summary() {
    return {
      dob: `${this.formatted.dob}</br>
          <span class="nhsuk-u-secondary-text-colour nhsuk-u-font-size-16">
            ${this.formatted.yearGroup}
          </span>`
    }
  }

  /**
   * Get tokenised values (to use in search queries)
   *
   * @returns {string} Tokens
   */
  get tokenized() {
    // Contact points of children with sensitive records can’t be searched for
    // Archived contacts can still be searched for
    const contactRelationships = [
      ...this.contactRelationships,
      ...this.archivedContactRelationships
    ]
    const contactRelationshipTokens = contactRelationships.map(
      (contactRelationship) =>
        this.isSensitive
          ? tokenize(contactRelationship, ['fullName'])
          : contactRelationship.tokenized
    )

    const childTokens = tokenize(this, [
      'nhsn',
      'fullName',
      'postalCode',
      'school.name'
    ])

    return [childTokens, contactRelationshipTokens].join(' ')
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
          const getFormattedNhsn = () =>
            formatNhsNumber(this.nhsn, this.isInvalid)

          switch (prop) {
            case 'fullNameAndNhsn':
              return formatWithSecondaryText(this.fullName, getFormattedNhsn())
            case 'nhsn':
              return getFormattedNhsn()
            case 'newUrn':
              return School.findOne(this.pendingChanges.school_id, this.context)
                ?.name
            case 'archiveReason':
              return formatOther(this.archiveReasonOther, this.archiveReason)
            case 'lastSearchedAt':
              return (
                formatDate(this.lastSearchedAt, {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                  hour12: true
                }) || 'Never'
              )
            case 'clinicProgramme_ids':
              return this.clinicProgramme_ids
                .map((id) => this.programmes[id].programme.nameTag)
                .join(' ')
            case 'contactRelationships':
              return formatList(
                this.contactRelationships.map(
                  (contactRelationship) =>
                    contactRelationship.fullNameAndRelationship
                )
              )
            case 'upcomingAppointments': {
              const appointmentDetails = this.appointments
                .filter((appointment) =>
                  [SessionStatus.Planned, SessionStatus.Active].includes(
                    appointment.session.status
                  )
                )
                .map((appointment) => {
                  const session = appointment.session
                  return formatWithSecondaryText(
                    `${session.location.name} on ${session.formatted.dateShort}`,
                    `For ${appointment.formatted.programmeNames}`,
                    true
                  )
                })
              return appointmentDetails.length
                ? formatList(appointmentDetails)
                : 'None'
            }
            case 'upcomingSchoolSessions': {
              const schoolPatientSessions = this.patientSessions.filter(
                (patientSession) => {
                  const session = patientSession.session
                  return (
                    session.type === SessionType.School &&
                    [SessionStatus.Planned, SessionStatus.Active].includes(
                      session.status
                    )
                  )
                }
              )
              if (schoolPatientSessions.length === 0) {
                return 'None'
              }
              const bySession = Object.groupBy(
                schoolPatientSessions,
                (patientSession) => patientSession.session_id
              )
              return formatList(
                Object.values(bySession).map((patientSessions) => {
                  const session = patientSessions[0].session
                  const sessionDetails = `${session.location.name} on ${session.formatted.dateShort}`
                  const programme_ids = patientSessions.map(
                    ({ programme_id }) => programme_id
                  )
                  const programmeNames = programmeNamesListForSentence(
                    programme_ids,
                    this.canBeOfferedMmrv,
                    ConjunctionType.and,
                    this.context
                  )
                  return formatWithSecondaryText(
                    sessionDetails,
                    `For ${programmeNames}`
                  )
                })
              )
            }
            default:
              return super.formatted?.[prop]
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
    return `/patients/${this.uuid}`
  }

  /**
   * Archive
   *
   * @param {string} uuid - Patient record UUID
   * @param {object} archive - Archive details
   * @param {object} context - Context
   * @returns {Patient} Archived patient record
   * @static
   */
  static archive(uuid, archive, context) {
    const archivedPatient = /** @type {Patient} */ (
      super.update(uuid, archive, context)
    )

    archivedPatient.addEvent({
      name: activity.patient.archived(archive),
      note: archive.archiveReasonOther,
      type: AuditEventType.Record,
      createdBy_uid: archive.createdBy_uid
    })

    return archivedPatient
  }

  /**
   * Add updates to activity log
   *
   * @param {Patient} before - Original values
   */
  addAuditRecord(before) {
    const updatedFields = getUpdatedFields(before, this)

    if (updatedFields.length) {
      this.addEvent({
        name: activity.patient.updated(),
        type: AuditEventType.Record,
        createdAt: today(),
        createdBy_uid: this.updatedBy_uid,
        updatedFields
      })
    }
  }

  /**
   * Add contact to patient, recording it in the activity log, and save
   *
   * @param {ContactRelationship} contactRelationship - Contact
   * @param {string} [createdBy_uid] - User who added the contact
   */
  addContactRelationship(contactRelationship, createdBy_uid) {
    this.contactRelationship_uuids.push(contactRelationship.uuid)

    this.addContactRelationshipEvent(
      activity.patient.contactRelationship(contactRelationship),
      createdBy_uid
    )
  }

  /**
   * Add event to activity log
   *
   * @param {Partial<AuditEvent>} event - Event
   */
  addEvent(event) {
    this.events.push(new AuditEvent(event))
  }

  /**
   * Add a change to one of the child’s contacts to the activity log, and save
   *
   * @param {string} name - Activity
   * @param {string} [createdBy_uid] - User who made the change
   */
  addContactRelationshipEvent(name, createdBy_uid) {
    this.addEvent({ name, type: AuditEventType.Record, createdBy_uid })
    Patient.update(this.uuid, this, this.context)
  }

  /**
   * Add a change to a contact’s phone number or email address to the activity
   * log, and save
   *
   * @param {string} action - Change made (new, confirm, archive or restore)
   * @param {ContactRelationship} contactRelationship - Contact
   * @param {Contact} contact - Contact point changed
   * @param {string} [createdBy_uid] - User who made the change
   */
  addContactEvent(action, contactRelationship, contact, createdBy_uid) {
    const activities = {
      new: activity.patient.contactAdded,
      confirm: activity.patient.contactConfirmed,
      archive: activity.patient.contactArchived,
      restore: activity.patient.contactRestored
    }

    this.addContactRelationshipEvent(
      activities[action](contactRelationship, contact),
      createdBy_uid
    )
  }

  /**
   * Add PSD instruction
   *
   * @param {Partial<Instruction>} instruction - PSD instruction
   */
  addInstruction(instruction) {
    this.instructions.push(new Instruction(instruction))
  }

  /**
   * Add patient to session
   *
   * @param {PatientSession} patientSession - PatientSession
   */
  addToSession(patientSession) {
    if (this.patientSession_uuids.includes(patientSession.uuid)) {
      return
    }

    this.patientSession_uuids.push(patientSession.uuid)

    patientSession = PatientSession.findOne(patientSession.uuid, this.context)

    if (patientSession?.session) {
      // Children are added to a school session when consent opens, but to a
      // clinic when they're booked into it
      const { session } = patientSession
      const addedAt =
        session.type === SessionType.Clinic
          ? patientSession.createdAt
          : session.consentOpenAt

      this.addEvent({
        name: this.#addedToSessionActivityName(patientSession),
        type: AuditEventType.ProgrammeNote,
        createdAt: addedAt,
        createdBy_uid: session.createdBy_uid,
        programme_ids: [patientSession.programme_id]
      })
    }
  }

  /**
   * Get the activity for being added to a session, which depends on the kind
   * of session, and for clinics, whether the child was booked in or dropped in
   *
   * @param {PatientSession} patientSession - Patient session
   * @returns {string} Activity name
   */
  #addedToSessionActivityName(patientSession) {
    const { session } = patientSession

    switch (session.type) {
      case SessionType.School:
        return activity.session.addedToSchoolSession(session)
      case SessionType.Clinic:
        return patientSession.clinicAttendanceType ===
          ClinicAttendanceType.Appointment
          ? activity.session.bookedIntoClinic(session)
          : activity.session.droppedIntoClinic(session)
      default:
        return activity.session.added(session)
    }
  }

  /**
   * Move the patient from one session to another (used when changing clinic appointments)
   *
   * @param {string} oldSession_id - the ID of the session we're moving the patientSession from
   * @param {string} newSession_id - the ID of the session we're moving the patientSession to
   */
  moveToSession(oldSession_id, newSession_id) {
    const patientSessions = this.patientSessions.filter(
      ({ session_id }) => session_id === oldSession_id
    )
    const updates = { session_id: newSession_id }
    patientSessions.forEach((patientSession) => {
      PatientSession.update(patientSession.uuid, updates, this.context)
    })

    const oldSession = Session.findOne(oldSession_id, this.context)
    const newSession = Session.findOne(newSession_id, this.context)
    this.addEvent({
      name: activity.session.moved(oldSession, newSession),
      type: AuditEventType.ProgrammeNote,
      createdAt: today(),
      createdBy_uid: newSession.createdBy_uid,
      programme_ids: patientSessions.map(({ programme_id }) => programme_id)
    })
  }

  /**
   * Invite contact to book a clinic appointment
   *
   * @param {Array<string>} programme_ids - The programmes for which the child's invited
   * @param {Date} [createdAt] - When the invitation was sent, if not now
   */
  inviteToClinic(programme_ids, createdAt) {
    this.clinicProgramme_ids = [
      ...new Set(this.clinicProgramme_ids.concat(programme_ids))
    ]

    for (const contactRelationship of this.contactRelationships) {
      this.addEvent({
        name: activity.notify['invite-clinic'](contactRelationship),
        type: AuditEventType.ProgrammeNote,
        messageRecipient: contactRelationship,
        messageTemplate: 'invite-clinic',
        createdAt,
        patient_uuid: this.uuid,
        programme_ids: programme_ids
      })
    }
  }

  /**
   * Invite contacts to give consent
   *
   * Automatic requests go out when the session’s consent window opens. Staff
   * can also send a request themselves, which goes out straight away
   *
   * @param {PatientSession} patientSession - Patient session
   * @param {string} [createdBy_uid] - User who sent the request, if not sent
   *   automatically
   */
  requestConsent(patientSession, createdBy_uid) {
    const createdAt = createdBy_uid
      ? today()
      : patientSession.session.consentOpenAt

    for (const contactRelationship of this.contactRelationships) {
      // Only contacts we know we can reach are sent requests and reminders
      if (contactRelationship.hasDeliveredContact) {
        this.addEvent({
          name: activity.notify.invite(contactRelationship),
          type: AuditEventType.ProgrammeNote,
          messageRecipient: contactRelationship,
          messageTemplate: 'invite',
          createdAt,
          createdBy_uid,
          patient_uuid: this.uuid,
          programme_ids: patientSession.session.programme_ids,
          session_id: patientSession.session.id
        })
      }
    }
  }

  /**
   * Send automatic reminder to contacts to give consent, if consent was
   * requested for the session and they haven’t responded to that request by
   * the time the session’s reminder is due
   *
   * @param {PatientSession} patientSession - Patient session
   */
  remindToGiveConsent(patientSession) {
    const { patientProgramme, session } = patientSession
    const requestedAt = session.consentOpenAt
    const remindAt = session.nextReminderDate

    // Reminder not yet due, or would be due before consent was requested?
    if (
      !remindAt ||
      isAfter(remindAt, today()) ||
      isBefore(remindAt, requestedAt)
    ) {
      return
    }

    // Consent wasn’t requested for this session, so there’s nothing to remind
    // contacts about (for example, they’d already given consent lasting until
    // the session)
    const consentRequest =
      patientProgramme.getConsentRequestNeedsForSession(session)
    if (!consentRequest?.shouldRequest) {
      return
    }

    // Already responded to the request before the reminder was due?
    // Responses from before the request don’t count, as the request asked for
    // a new response
    const hasRespondedToRequest = patientProgramme.hasReplyBetween(
      requestedAt,
      remindAt
    )
    if (hasRespondedToRequest) {
      return
    }

    for (const contactRelationship of this.contactRelationships) {
      // Only contacts we know we can reach are sent requests and reminders
      if (contactRelationship.hasDeliveredContact) {
        patientSession.sendConsentReminder(
          { createdAt: remindAt },
          contactRelationship
        )
      }
    }
  }

  /**
   * Record reply
   *
   * @param {Reply} reply - Reply
   */
  addReply(reply) {
    if (!reply) {
      return
    }

    const isNew = !this.replies[reply.uuid]

    let name
    if (reply.isInvalidated) {
      name = activity.consent.invalid(reply)
    } else if (isNew) {
      name = activity.consent.created(reply)
    } else {
      name = activity.consent.updated(reply)
    }

    this.reply_uuids.push(reply.uuid)
    this.addEvent({
      name,
      type: AuditEventType.ProgrammeNote,
      createdAt: isNew ? reply.createdAt : today(),
      createdBy_uid: reply.createdBy_uid,
      programme_ids: [reply.programme_id]
    })
  }

  /**
   * Record vaccination
   *
   * @param {Vaccination} vaccination - Vaccination
   */
  recordVaccination(vaccination) {
    this.vaccination_uuids.push(vaccination.uuid)

    this.addEvent({
      name: activity.vaccination.recorded(vaccination),
      note: vaccination.note,
      type: AuditEventType.ProgrammeNote,
      createdAt: vaccination.updatedAt || vaccination.createdAt,
      createdBy_uid: vaccination.createdBy_uid,
      programme_ids: [vaccination.programme_id]
    })

    let messageTemplate
    switch (vaccination.outcome) {
      case VaccinationOutcome.Vaccinated:
      case VaccinationOutcome.PartVaccinated:
        messageTemplate = 'vaccination-given'
        break
      case VaccinationOutcome.AlreadyVaccinated:
        messageTemplate = 'vaccination-already-had'
        break
      case VaccinationOutcome.Absent:
        messageTemplate = 'vaccination-not-given-absent'
        break
      case VaccinationOutcome.DoNotVaccinate:
        messageTemplate =
          'vaccination-not-given-contraindicated-do-not-vaccinate'
        break
      case VaccinationOutcome.Refused:
        messageTemplate = 'vaccination-not-given-refused'
        break
      case VaccinationOutcome.Unwell:
        messageTemplate = 'vaccination-not-given-unwell'
        break
      default:
        messageTemplate = 'vaccination-deleted'
    }

    for (const contactRelationship of this.contactRelationships) {
      if (vaccination.outcome !== VaccinationOutcome.AlreadyVaccinated) {
        this.addEvent({
          name: activity.notify['vaccination-reminder'](contactRelationship),
          messageRecipient: contactRelationship,
          messageTemplate: 'vaccination-reminder',
          createdAt: removeDays(vaccination.createdAt, 7),
          patient_uuid: this.uuid,
          programme_ids: [vaccination.programme_id],
          session_id: vaccination.session_id
        })
      }

      this.addEvent({
        name: activity.notify[messageTemplate](contactRelationship),
        messageRecipient: contactRelationship,
        messageTemplate,
        createdAt: vaccination.updatedAt || vaccination.createdAt,
        patient_uuid: this.uuid,
        programme_ids: [vaccination.programme_id],
        session_id: vaccination.session_id,
        vaccination_uuid: vaccination.uuid
      })
    }
  }

  /**
   * Save note
   *
   * @param {AuditEvent} event - Event
   */
  saveNote(event) {
    this.addEvent({
      name: activity.note.created(AuditEventType.RecordNote),
      note: event.note,
      type: AuditEventType.Record,
      createdBy_uid: event.createdBy_uid
    })
  }

  /**
   * Add notice
   *
   * @param {Notice} notice - Notice
   */
  addNotice(notice) {
    let name
    switch (true) {
      case notice.type === NoticeType.Deceased:
        // Update patient record with date of death
        this.dod = removeDays(today(), 5)
        name = `Record updated with child’s date of death`
        break
      case notice.type === NoticeType.NoNotify &&
        this.contactRelationships[0]?.canNotify:
        // Notify request to not share vaccination with GP
        this.contactRelationships[0].canNotify = false
        name = `Child gave consent for HPV and flu vaccinations under Gillick competence and does not want their parents to be notified.\n\nThese records are not automatically synced with GP records.\n\nYour team must let the child’s GP know they were vaccinated.`
        break
      case notice.type === NoticeType.Invalid:
        // Flag record as invalid
        this.isInvalid = true
        name = `Record flagged as invalid`
        break
      case notice.type === NoticeType.Sensitive:
        // Flag record as sensitive
        this.isSensitive = true
        name = `Record flagged as sensitive`
        break
      default:
    }

    this.addEvent({
      type: AuditEventType.Notice,
      name,
      createdAt: notice.createdAt
    })
  }
}

/**
 * @import { ArchiveRecordReason } from '../enums.js'
 * @import { Contact, Notice } from '../models.js'
 * @import { ChildOptions } from './child.js'
 */
