import { getAllCountries } from 'countries-and-timezones'

/**
 * @readonly
 * @enum {CountryData}
 */
export const Country = Object.fromEntries(
  Object.entries(getAllCountries()).map(([key, value]) => [key, value.name])
)

/**
 * @readonly
 * @enum {string}
 */
export const AcademicYear = {
  2024: '2024 to 2025',
  2025: '2025 to 2026',
  2026: '2026 to 2027'
}

/**
 * @readonly
 * @enum {string}
 */
export const AdditionalNeeds = {
  Basic: 'Basic freeform text',
  Structured: 'Impairments and adjusstments flags'
}

/**
 * @readonly
 * @enum {string}
 */
export const Adjustment = {
  AssistanceAnimal: 'Has an assistance animal',
  Distraction: 'Needs a distraction while having the vaccination',
  ExtendedAppointment: 'Needs an extended appointment',
  FirstAppointment: 'Needs the first appointment',
  LastAppointment: 'Needs the last appointment',
  Privacy: 'Needs a private space',
  HomeVisit: 'Needs a home visit',
  Other: 'Other reasonable adjustment',
  None: 'None'
}

/**
 * @readonly
 * @enum {string}
 */
export const AppointmentAbandonmentReason = {
  Distance: 'All clinics are too far from my preferred location',
  DayOfWeek: 'No appointments are on convenient days for me',
  TimeOfDay: 'No appointments are at convenient times for me',
  Other: 'Other'
}

/**
 * @readonly
 * @enum {string}
 */
export const AppointmentLengthType = {
  Default: 'Calculated from vaccinations and methods',
  Specific: 'Set by the SAIS team'
}

/**
 * @readonly
 * @enum {string}
 */
export const AppointmentOverrunResolution = {
  Shorten: 'Shorten the appointment',
  ChooseNewTime: 'Choose a new start time'
}

/**
 * @readonly
 * @enum {string}
 */
export const ArchiveRecordReason = {
  Deceased: 'The child was reported as deceased',
  Duplicate: 'It’s a duplicate',
  Error: 'It was imported in error',
  Moved: 'The child has moved out of the area',
  Other: 'Other'
}

/**
 * @readonly
 * @enum {string}
 */
export const AuditEventType = {
  Notice: 'Notice',
  Reminder: 'Reminder',
  Record: 'Change to child record',
  ProgrammeNote: 'Programme note',
  RecordNote: 'Child record note',
  SessionNote: 'Session note'
}

/**
 * @readonly
 * @enum {string}
 */
export const ClinicAppointmentStatus = {
  Booked: 'Booked',
  Abandoned: 'Not booked',
  Archived: 'Archived',
  Cancelled: 'Cancelled'
}

/**
 * @readonly
 * @enum {string}
 */
export const ClinicAttendanceType = {
  Appointment: 'Appointment',
  DropIn: 'Drop-in'
}

/**
 * @readonly
 * @enum {string}
 */
export const ClinicBookingJourneyType = {
  ParentOnline: 'New booking from parent’s invite',
  PhoneBooking: 'New booking from child record',
  DataMigration: 'New booking from clinic session',
  TeamEditing: 'SAIS team editing a booking'
}

/**
 * @readonly
 * @enum {string}
 */
export const ClinicInvitationJourneyType = {
  Bulk: 'Bulk invite from the Children list',
  Patient: 'Invite a child from their child record',
  School: 'Invite all children at a school',
  Session: 'Invite children not vaccinated in a school session',
  BookingLink: 'Share a booking link'
}

/**
 * @readonly
 * @enum {string}
 */
export const ClinicType = {
  Open: 'Appointment-based',
  DropIn: 'Drop-in only'
}

/**
 * Year groups a SAIS team can be commissioned to vaccinate, in addition to
 * those in the standard SAIS specification for a programme
 *
 * @readonly
 * @enum {string}
 */
export const CommissionedYearGroupNames = {
  PreSchool: 'Pre-school',
  SixthForm: 'Sixth form'
}

/**
 * Year groups covered by each commissioned year groups option
 *
 * @type {Record<CommissionedYearGroupNames, Array<number>>}
 */
export const CommissionedYearGroupValues = {
  [CommissionedYearGroupNames.PreSchool]: [-2, -1],
  [CommissionedYearGroupNames.SixthForm]: [12, 13]
}

/**
 * @readonly
 * @enum {string}
 */
export const ConsentStatus = {
  NotDelivered: 'Request failed',
  NoResponse: 'No response',
  Inconsistent: 'Conflicting consent',
  Given: 'Consent given',
  GivenForAlternativeInjection: 'Consent given for injected vaccine',
  GivenForIntranasal: 'Consent given for nasal spray',
  Declined: 'Follow up requested',
  Refused: 'Consent refused',
  FinalRefusal: 'Refusal confirmed'
}

/**
 * @readonly
 * @enum {string}
 */
export const ConsentVaccineCriteria = {
  AlternativeFluInjectionOnly: 'Injection only',
  AlternativeMMRInjectionOnly: 'Gelatine-free injection only',
  IntranasalOnly: 'Nasal spray only',
  IntranasalPreferred: 'Nasal spray preferred',
  NoMMRPreference: 'No preference'
}

/**
 * @readonly
 * @enum {string}
 */
export const ConsentWindow = {
  Opening: 'Opening',
  Open: 'Open',
  Closed: 'Closed',
  None: 'Session not scheduled'
}

/**
 * @readonly
 * @enum {string}
 */
export const DayOfTheWeek = {
  Monday: 'Monday',
  Tuesday: 'Tuesday',
  Wednesday: 'Wednesday',
  Thursday: 'Thursday',
  Friday: 'Friday',
  Saturday: 'Saturday',
  Sunday: 'Sunday'
}

/**
 * @readonly
 * @enum {string}
 */
export const DownloadFormat = {
  CSV: 'CSV',
  CarePlus: 'XLSX for CarePlus (System C)',
  SystmOne: 'XLSX for SystmOne (TPP)',
  XLSX: 'XLSX'
}

/**
 * @readonly
 * @enum {string}
 */
export const DownloadVariable = {
  Gender: 'Gender',
  LocalAuthority: 'Local Authority',
  School: 'School',
  YearGroup: 'Year Group'
}

/**
 * @readonly
 * @enum {string}
 */
export const DownloadType = {
  Cohort: 'Aggregate vaccination and consent data',
  Moves: 'School moves',
  Report: 'Child-level vaccination data',
  Session: 'Session spreadsheet'
}

/**
 * @readonly
 * @enum {string}
 */
export const EthnicGroup = {
  White: 'White',
  Mixed: 'Mixed or multiple ethnic groups',
  Asian: 'Asian or Asian British',
  Black: 'Black, African, Caribbean or Black British',
  Other: 'Other ethnic group',
  Withheld: 'Prefer not to say'
}

/**
 * @readonly
 * @enum {string}
 */
export const EthnicBackgroundWhite = {
  British: 'English, Welsh, Scottish, Northern Irish or British',
  Irish: 'Irish',
  GRT: 'Gypsy or Irish Traveller',
  Other: 'Any other White background'
}

/**
 * @readonly
 * @enum {string}
 */
export const EthnicBackgroundMixed = {
  WhiteBlack: 'White and Black Caribbean',
  WhiteAfrican: 'White and Black African',
  WhiteAsian: 'White and Asian',
  Other: 'Any other mixed or multiple ethnic background'
}

/**
 * @readonly
 * @enum {string}
 */
export const EthnicBackgroundAsian = {
  Indian: 'Indian',
  Pakistani: 'Pakistani',
  Bangladeshi: 'Bangladeshi',
  Chinese: 'Chinese',
  Other: 'Any other Asian background'
}

/**
 * @readonly
 * @enum {string}
 */
export const EthnicBackgroundBlack = {
  African: 'African',
  Caribbean: 'Caribbean',
  Other: 'Any other Black, African or Caribbean background'
}

/**
 * @readonly
 * @enum {string}
 */
export const EthnicBackgroundOther = {
  Arab: 'Arab',
  Other: 'Any other ethnic group'
}

/**
 * @typedef {EthnicBackgroundWhite | EthnicBackgroundMixed | EthnicBackgroundAsian | EthnicBackgroundBlack | EthnicBackgroundOther} EthnicBackground
 */

/**
 * @readonly
 * @enum {string}
 */
export const Gender = {
  Female: 'Female',
  Male: 'Male',
  NotKnown: 'Not known',
  NotSpecified: 'Not specified'
}

/**
 * @readonly
 * @enum {string}
 */
export const GillickCompetent = {
  True: 'Child assessed as Gillick competent',
  False: 'Child assessed as not Gillick competent'
}

/**
 * @readonly
 * @enum {string}
 */
export const Impairment = {
  Vision: 'Vision',
  Hearing: 'Hearing',
  Mobility: 'Mobility',
  Memory: 'Memory',
  MentalHealth: 'Mental health',
  Communicative: 'Social or communication differences',
  Other: 'Other',
  None: 'None'
}

/**
 * @readonly
 * @enum {string}
 */
export const InstructionMethod = {
  Triage: 'During triage',
  Bulk: 'With other PSDs for the session'
}

/**
 * @readonly
 * @enum {string}
 */
export const InstructionStatus = {
  Given: 'PSD added',
  Needed: 'PSD not added'
}

/**
 * @readonly
 * @enum {string}
 */
export const LocationSearchType = {
  Postcode: 'Postcode',
  Outcode: 'Outcode',
  Place: 'Place'
}

/**
 * @readonly
 * @enum {string}
 */
export const LocationType = {
  Clinic: 'Community clinic',
  Home: 'At the child’s home',
  School: 'School',
  Other: 'Another location'
}

/**
 * @readonly
 * @enum {string}
 */
export const MoveSource = {
  Cohort: 'Cohort record',
  Consent: 'Consent response',
  School: 'Class list',
  External: 'Another SAIS team'
}

/**
 * @readonly
 * @enum {string}
 */
export const NoticeType = {
  Deceased: 'Deceased',
  Invalid: 'Invalid',
  NoNotify: 'Do not notify parents',
  Sensitive: 'Sensitive'
}

/**
 * @readonly
 * @enum {string}
 */
export const ContactType = {
  Email: 'Email address',
  Phone: 'Phone number'
}

/**
 * @readonly
 * @enum {string}
 */
export const ContactSource = {
  Cohort: 'Cohort record',
  ClassList: 'Class list record',
  ConsentResponse: 'Consent response',
  ClinicBooking: 'Clinic booking',
  Manual: 'Added manually'
}

/**
 * @readonly
 * @enum {string}
 */
export const NotifyEmailStatus = {
  Delivered: 'Delivered',
  Permanent: 'Email address does not exist',
  Temporary: 'Inbox not accepting messages right now',
  Technical: 'Technical failure'
}

/**
 * @readonly
 * @enum {string}
 */
export const NotifySmsStatus = {
  Delivered: 'Delivered',
  Permanent: 'Not delivered',
  Temporary: 'Phone not accepting messages right now',
  Technical: 'Technical failure'
}

/**
 * @readonly
 * @enum {string}
 */
export const RelationshipType = {
  Mum: 'Mum',
  Dad: 'Dad',
  Fosterer: 'Foster carer',
  Guardian: 'Guardian',
  Other: 'Other',
  Unknown: 'Unknown'
}

/**
 * @readonly
 * @enum {string}
 */
export const PartOfTheDay = {
  EarlyMorning: 'Early morning (before 9am)',
  Morning: 'Morning (9am to midday)',
  EarlyAfternoon: 'Early afternoon (midday to 3pm)',
  LateAfternoon: 'Late afternoon (3pm to 6pm)',
  Evening: 'Evening (after 6pm)'
}

/**
 * @readonly
 * @enum {string}
 */
export const PatientStatus = {
  Ineligible: 'Not eligible',
  Consent: 'Needs consent',
  SelfConsent: 'Can self-consent',
  Refused: 'Has a refusal',
  Triage: 'Needs triage',
  Due: 'Due vaccination',
  Deferred: 'Unable to vaccinate',
  PartiallyVaccinated: 'Partially vaccinated',
  Vaccinated: 'Fully vaccinated'
}

/**
 * @readonly
 * @enum {string}
 */
export const PatientClinicStatus = {
  Ready: 'Eligible for clinic',
  Invited: 'Invited',
  Booked: 'Booked'
}

/**
 * @readonly
 * @enum {string}
 */
export const PatientSchoolStatus = {
  Ready: 'Bring to session',
  NoResponse: 'No consent response',
  NoAction: 'No action needed'
}

/**
 * @readonly
 * @enum {string}
 */
export const PatientConsentStatus = {
  NotScheduled: 'No request scheduled',
  Scheduled: 'Request scheduled',
  NoDetails: 'No contact details',
  NotDelivered: 'Request failed',
  NoResponse: 'No response'
}

/**
 * @readonly
 * @enum {string}
 */
export const PatientIneligibleStatus = {
  Pending: 'Not eligible yet',
  AgedOut: 'Not eligible for school age immunisation',
  Expired: 'No longer eligible'
}

/**
 * @readonly
 * @enum {string}
 */
export const PatientTriageStatus = {
  Responses: 'Review health questions',
  Consultation: 'Triage in person'
}

/**
 * @readonly
 * @enum {string}
 */
export const PatientDueStatus = {
  Only: 'Due vaccination',
  First: 'Due 1st dose',
  Second: 'Due 2nd dose',
  Third: 'Due 3rd dose'
}

/**
 * @readonly
 * @enum {string}
 */
export const PatientRefusedStatus = {
  Conflict: 'Conflicting consent',
  FollowUp: 'Follow-up requested',
  NotInSchool: 'Do not vaccinate in school',
  Refusal: 'Consent refused'
}

/**
 * @readonly
 * @enum {string}
 */
export const PatientDeferredStatus = {
  ChildAbsent: 'Child absent',
  ChildRefused: 'Child refused',
  ChildUnwell: 'Child unwell',
  DoNotVaccinate: 'Contraindicated',
  DelayVaccination: 'Delay vaccination',
  InvitedToClinic: 'Invited to clinic'
}

/**
 * @readonly
 * @enum {string}
 */
export const PatientVaccinatedStatus = {
  Vaccinated: 'Vaccinated by team',
  AlreadyVaccinated: 'Already vaccinated'
}

/**
 * @readonly
 * @enum {string}
 */
export const PreScreenQuestion = {
  IsWell: 'is not acutely unwell',
  IsPregnant: 'is not pregnant',
  IsMedicated: 'is not taking any medication which prevents vaccination',
  IsAsthmatic:
    'if they have asthma, has not had a flare-up of symptoms in the past 72 hours, including wheezing or needing to use a reliever inhaler more than usual',
  IsHappy: 'knows what the vaccination is for, and agrees to have it',
  IsNotContraindicated:
    'has no other contraindications which prevent vaccination'
}

/**
 * @readonly
 * @enum {string}
 */
export const ProgrammeType = {
  _4in1: '4-in-1',
  _5in1: '5-in-1',
  _6in1: '6-in-1',
  Flu: 'Flu',
  HPV: 'HPV',
  TdIPV: 'Td/IPV',
  MenACWY: 'MenACWY',
  MMR: 'MMR',
  Other: 'A programme administered outside the UK'
}

/**
 * @readonly
 * @enum {string}
 */
export const PsdUsage = {
  None: 'No',
  NasalFluOnly: 'Yes, flu nasal spray only',
  All: 'Yes, all programmes and vaccine methods'
}

/**
 * @readonly
 * @enum {string}
 */
export const SchoolTerm = {
  Autumn: 'Autumn',
  Spring: 'Spring',
  Summer: 'Summer'
}

/**
 * @readonly
 * @enum {string}
 */
export const SessionPresetName = {
  Flu: 'Flu',
  HPV: 'HPV',
  Doubles: 'Doubles',
  MMR: 'MMR(V)',
  AutumnCatchup: 'Flu and MMR(V)',
  SpringCatchup: 'HPV and MMR(V)',
  SummerCatchup: 'HPV, MenACWY, Td/IPV and MMR(V)'
}

/**
 * @readonly
 * @enum {string}
 */
export const SchoolStatus = {
  Open: 'Open',
  Opening: 'Opening soon',
  Closed: 'Closed',
  Closing: 'Closing soon'
}

/**
 * @readonly
 * @enum {string}
 */
export const SchoolClosureReason = {
  Amalgamated: 'Amalgamated',
  Closed: 'Closed',
  Merged: 'Merged',
  Split: 'Split',
  Succeeded: 'Succeeded'
}

/**
 * @readonly
 * @enum {string}
 */
export const SessionConsentContacts = {
  All: 'All children, including those who already have a refusal',
  NonRefusers: 'Only children without a refusal'
}

/**
 * Why consent should (or shouldn’t) be requested from a child’s parents for
 * a school session
 *
 * @readonly
 * @enum {string}
 */
export const ConsentRequestReason = {
  // Consent should be requested
  NoConsent: 'No consent',
  ConsentExpiresBeforeSession: 'Consent expires before the session',
  SessionContactsRefusals: 'Session requests consent despite a refusal',
  // Consent shouldn’t be requested
  ConsentLastsUntilSession: 'Consent lasts until the session',
  Refused: 'Refused',
  AlreadyVaccinated: 'Already vaccinated',
  SelfConsent: 'Child can consent for themselves'
}

/**
 * @readonly
 * @enum {string}
 */
export const SessionMMRConsent = {
  Standard: 'Standard request',
  Outbreak: 'Outbreak request'
}

/**
 * @typedef {object} SessionPreset
 * @property {SessionPresetName} name - Session preset name
 * @property {boolean} active - Whether preset is active
 * @property {boolean} [clinicOnly] - Whether preset is for clinics only
 * @property {boolean} [adolescent] - Adolescent programme flag
 * @property {Array<ProgrammeType>} programmeTypes - Preset programme types
 * @property {SchoolTerm} term - School term to schedule session
 * @property {string} slug - URI part unique to this preset, used in clinic booking URIs
 */

/**
 * @readonly
 * @enum {Array<SessionPreset>}
 */
export const SessionPresets = [
  {
    name: SessionPresetName.Flu,
    active: true,
    programmeTypes: [ProgrammeType.Flu],
    term: SchoolTerm.Autumn,
    slug: 'flu'
  },
  {
    name: SessionPresetName.HPV,
    active: true,
    adolescent: true,
    programmeTypes: [ProgrammeType.HPV],
    term: SchoolTerm.Spring,
    slug: 'hpv'
  },
  {
    name: SessionPresetName.Doubles,
    active: true,
    adolescent: true,
    programmeTypes: [ProgrammeType.MenACWY, ProgrammeType.TdIPV],
    term: SchoolTerm.Summer,
    slug: 'doubles'
  },
  {
    name: SessionPresetName.MMR,
    active: true,
    programmeTypes: [ProgrammeType.MMR],
    term: SchoolTerm.Spring,
    slug: 'mmr'
  },
  {
    name: SessionPresetName.AutumnCatchup,
    active: true,
    clinicOnly: true,
    programmeTypes: [ProgrammeType.Flu, ProgrammeType.MMR],
    term: SchoolTerm.Autumn,
    slug: 'autumn-catch-up'
  },
  {
    name: SessionPresetName.SpringCatchup,
    active: true,
    clinicOnly: true,
    programmeTypes: [ProgrammeType.HPV, ProgrammeType.MMR],
    term: SchoolTerm.Spring,
    slug: 'spring-catch-up'
  },
  {
    name: SessionPresetName.SummerCatchup,
    active: true,
    clinicOnly: true,
    programmeTypes: [
      ProgrammeType.HPV,
      ProgrammeType.MenACWY,
      ProgrammeType.TdIPV,
      ProgrammeType.MMR
    ],
    term: SchoolTerm.Summer,
    slug: 'summer-catch-up'
  }
]

/**
 * @readonly
 * @enum {string}
 */
export const RecordVaccineCriteria = {
  NoMMRPreference: 'No preference',
  AlternativeFluInjectionOnly: 'Injected vaccine only',
  AlternativeMMRInjectionOnly: 'Gelatine-free injection only',
  IntranasalOnly: 'Nasal spray only',
  IntranasalPreferred: 'Nasal spray preferred'
}

/**
 * @readonly
 * @enum {string}
 */
export const RegistrationStatus = {
  Pending: 'Not registered yet',
  Present: 'Attending session',
  Absent: 'Absent from session',
  Complete: 'Completed session'
}

/**
 * @readonly
 * @enum {string}
 */
export const ReplyDecision = {
  AlreadyVaccinated: 'Already vaccinated',
  NoResponse: 'No response',
  Given: 'Consent given',
  OnlyAlternativeInjection: 'Consent given for flu injection',
  OnlyMenACWY: 'Consent given for MenACWY only',
  OnlyTdIPV: 'Consent given for Td/IPV only',
  Declined: 'Follow up requested',
  Refused: 'Consent refused'
}

/**
 * @readonly
 * @enum {string}
 */
export const ReplyMethod = {
  Website: 'Online',
  Phone: 'By phone',
  Paper: 'Paper form',
  InPerson: 'In person'
}

/**
 * @readonly
 * @enum {string}
 */
export const ReplyRefusal = {
  Gelatine: 'I’m concerned the nasal vaccine contains gelatine',
  GelatineMMR: 'I’m concerned the vaccine contains gelatine',
  AlreadyVaccinated: 'Vaccine already received',
  AlreadyVaccinatedMMR: 'Already had both doses of the MMR vaccine',
  GettingElsewhere: 'Vaccine will be given elsewhere',
  Medical: 'Medical reasons',
  OutsideSchool: 'Do not want vaccination in school',
  Personal: 'Personal choice',
  Other: 'Other'
}

/**
 * What a research session is for
 *
 * @readonly
 * @enum {string}
 */
export const ResearchSessionPurpose = {
  UserResearch: 'User research',
  Walkthrough: 'Walkthrough'
}

/**
 * @readonly
 * @enum {string}
 */
export const SchoolPhase = {
  Nursery: 'Nursery',
  Primary: 'Primary',
  Secondary: 'Secondary',
  Other: 'Other'
}

/**
 * @readonly
 * @enum {string}
 */
export const SchoolYearGroup = {
  0: 'Reception',
  1: 'Year 1',
  2: 'Year 2',
  3: 'Year 3',
  4: 'Year 4',
  5: 'Year 5',
  6: 'Year 6',
  7: 'Year 7',
  8: 'Year 8',
  9: 'Year 9',
  10: 'Year 10',
  11: 'Year 11',
  12: 'Year 12',
  13: 'Year 13'
}

/**
 * @readonly
 * @enum {string}
 */
export const ScreenVaccineCriteria = {
  AlternativeFluInjectionOnly:
    'The parent has consented to the injected vaccine only',
  AlternativeMMRInjectionOnly:
    'The parent has consented to the gelatine-free vaccine only',
  IntranasalOnly: 'The parent has consented to the nasal spray only',
  IntranasalPreferred:
    'The parent has consented to the injected vaccine being offered if the nasal spray is not suitable'
}

/**
 * @readonly
 * @enum {string}
 */
export const ScreenStatus = {
  Vaccinate: 'Safe to vaccinate',
  VaccinateAlternativeFluInjectionOnly: 'Safe to vaccinate with injection',
  VaccinateAlternativeMMRInjectionOnly:
    'Safe to vaccinate with gelatine-free injection',
  VaccinateIntranasalOnly: 'Safe to vaccinate with nasal spray',
  NeedsTriage: 'Needs triage',
  InvitedToClinic: 'Invited to clinic',
  DelayVaccination: 'Delay vaccination',
  DoNotVaccinate: 'Do not vaccinate'
}

/**
 * @readonly
 * @enum {string}
 */
export const SessionStatus = {
  Active: 'In progress',
  Unplanned: 'Not scheduled',
  Planned: 'Scheduled',
  Completed: 'Completed',
  Closed: 'Closed',
  Cancelled: 'Cancelled'
}

/**
 * @readonly
 * @enum {string}
 */
export const SessionType = {
  Clinic: 'Community clinic',
  School: 'School session',
  Home: 'Home visit'
}

/**
 * @readonly
 * @enum {boolean|number}
 */
export const TeamDefaults = {
  SessionOpenWeeks: 3,
  SessionReminderWeeks: 1,
  SchoolSessionRegistration: true,
  ClinicSessionRegistration: true,
  NasalSprayDuration: 5,
  InjectionDuration: 10
}

/**
 * @readonly
 * @enum {string}
 */
export const TeamType = {
  SAIS: 'SAIS team',
  ICB: 'Integrated care board',
  School: 'School'
}

/**
 * @readonly
 * @enum {string}
 */
export const UploadFormat = {
  Arbor: 'Arbor',
  Bromcom: 'Bromcom',
  Mavis: 'Mavis CSV',
  SIMS: 'SIMS'
}

/**
 * @readonly
 * @enum {string}
 */
export const UploadType = {
  Cohort: 'Child records',
  School: 'Class list records',
  Report: 'Vaccination records'
}

/**
 * @readonly
 * @enum {string}
 */
export const UploadStatus = {
  Requested: 'Requested',
  Pending: 'Check before sending',
  Processing: 'Processing',
  Failed: 'Failed',
  Invalid: 'Invalid',
  Review: 'Needs review',
  Approved: 'Approved',
  ApprovedWithIssues: 'Approved, with issues',
  Rejected: 'Rejected'
}

/**
 * Outcome of processing an uploaded file
 *
 * - Invalid: a few rows have validation errors
 * - Valid: passes validation
 * - WrongFormat: file is not in the chosen format
 *
 * @readonly
 * @enum {string}
 */
export const UploadOutcome = {
  Invalid: 'Invalid',
  Valid: 'Valid',
  WrongFormat: 'Wrong format'
}

/**
 * Outcome for a record in an uploaded file, compared with records in Mavis
 *
 * - New: no matching record in Mavis, so approving the upload adds one
 * - Unchanged: matches a record in Mavis, and nothing would change
 * - Updated: matches a record in Mavis, which approving the upload updates
 *   without needing review (for example, adding a missing NHS number)
 * - CloseMatch: matches a record in Mavis, but some details differ, so needs
 *   reviewing
 *
 * @readonly
 * @enum {string}
 */
export const UploadRecordOutcome = {
  New: 'New',
  Unchanged: 'Unchanged',
  Updated: 'Updated',
  CloseMatch: 'Close match'
}

/**
 * How a record in an uploaded file was matched to a record in Mavis
 *
 * - NhsNumber: on NHS number
 * - Demographics: on name, date of birth and postcode
 *
 * @readonly
 * @enum {string}
 */
export const UploadRecordMatch = {
  NhsNumber: 'NHS number',
  Demographics: 'Demographics'
}

/**
 * How a close match was resolved, once an upload has been approved
 *
 * - Accepted: use the values in the file
 * - Rejected: keep the record in Mavis, so nothing changes
 * - KeptBoth: add the record in the file as a new record (only for close
 *   matches not matched on NHS number)
 *
 * @readonly
 * @enum {string}
 */
export const UploadRecordResolution = {
  Accepted: 'Accepted',
  Rejected: 'Rejected',
  KeptBoth: 'Kept both'
}

/**
 * Level of a check on an upload that may be wrong
 *
 * - Warning: the upload can be approved, but should be checked first
 * - Error: the upload can’t be approved
 *
 * @readonly
 * @enum {string}
 */
export const UploadCheckLevel = {
  Warning: 'Warning',
  Error: 'Error'
}

/**
 * Upload status, as shown to SAIS teams
 *
 * Until a school admin sends an upload for approval, it is private to them.
 * If a SAIS team requested the upload, they see it as still requested.
 *
 * @readonly
 * @enum {string}
 */
export const TeamUploadStatus = {
  Requested: UploadStatus.Requested,
  Processing: UploadStatus.Processing,
  Failed: UploadStatus.Failed,
  Invalid: UploadStatus.Invalid,
  Review: UploadStatus.Review,
  Approved: UploadStatus.Approved,
  ApprovedWithIssues: UploadStatus.ApprovedWithIssues,
  Rejected: UploadStatus.Rejected
}

/**
 * Upload status, as shown to school users
 *
 * School users see the uploads they have uploaded themselves, and a class list
 * that needs review by a SAIS team has been sent for approval by the school.
 *
 * @readonly
 * @enum {string}
 */
export const SchoolUploadStatus = {
  Processing: UploadStatus.Processing,
  Pending: UploadStatus.Pending,
  Failed: UploadStatus.Failed,
  Invalid: UploadStatus.Invalid,
  Submitted: 'Sent for approval',
  Approved: UploadStatus.Approved,
  Rejected: UploadStatus.Rejected
}

/**
 * @readonly
 * @enum {string}
 */
export const UserRole = {
  Nurse: 'Nurse',
  NursePrescriber: 'Prescribing nurse',
  Pharmacist: 'Pharmacist',
  HCA: 'Healthcare assistant',
  MedicalSecretary: 'Medical secretary',
  DataConsumer: 'Data consumer',
  SchoolSecretary: 'School administrator'
}

/**
 * @readonly
 * @enum {string}
 */
export const VaccinationOutcome = {
  Vaccinated: 'Vaccinated',
  PartVaccinated: 'Partially vaccinated',
  AlreadyVaccinated: 'Already had the vaccine',
  ConsentRefused: 'Consent refused',
  Refused: 'Child refused',
  Absent: 'Child absent',
  Unwell: 'Child unwell',
  InvitedToClinic: 'Invited to clinic',
  DelayVaccination: 'Delay vaccination',
  DoNotVaccinate: 'Contraindicated'
}

/**
 * @readonly
 * @enum {string}
 */
export const VaccinationMethod = {
  Intranasal: 'Nasal spray',
  Intramuscular: 'Intramuscular (IM) injection',
  Subcutaneous: 'Subcutaneous injection'
}

/**
 * @readonly
 * @enum {string}
 */
export const VaccinationSite = {
  Nose: 'Nose',
  ArmLeftUpper: 'Left arm (upper position)',
  ArmLeftLower: 'Left arm (lower position)',
  ArmRightUpper: 'Right arm (upper position)',
  ArmRightLower: 'Right arm (lower position)',
  ThighLeft: 'Left thigh',
  ThighRight: 'Right thigh',
  Other: 'Other'
}

/**
 * @readonly
 * @enum {string}
 */
export const VaccinationProtocol = {
  PGD: 'Patient group direction (PGD)',
  PSD: 'Patient specific direction (PSD)',
  VGD: 'Vaccine group direction (VGD)'
}

/**
 * @readonly
 * @enum {string}
 */
export const VaccinationSource = {
  Service: 'Recorded in Mavis',
  HistoricalUpload: 'Uploaded as a historical vaccination',
  NhsImmunisationsApi: 'External source such as GP practice',
  ConsentRefusal: 'Parent reported already vaccinated'
}

/**
 * @readonly
 * @enum {string}
 */
export const VaccinationSyncStatus = {
  CannotSync: 'Cannot sync',
  NotSynced: 'Not synced',
  Pending: 'Pending',
  Synced: 'Synced',
  Failed: 'Failed'
}

/**
 * @readonly
 * @enum {string}
 */
export const VaccineCriteria = {
  AlternativeInjection: 'Gelatine-free injection',
  Injection: 'Injection',
  Intranasal: 'Nasal spray'
}

/**
 * @readonly
 * @enum {string}
 */
export const VaccineMethod = {
  Injection: 'Injection',
  Intranasal: 'Nasal spray'
}

/**
 * @readonly
 * @enum {string}
 */
export const VaccineSideEffect = {
  AppetiteLoss: 'loss of appetite',
  BlockedNose: 'a runny or blocked nose',
  Bruising: 'bruising or itching at the site of the injection',
  Dizzy: 'dizziness',
  Drowsy: 'feeling drowsy',
  Headache: 'a headache',
  Irritable: 'feeling irritable',
  PainArms: 'pain in the arms, hands, fingers',
  PainSite: 'pain, swelling or itchiness where the injection was given',
  Rash: 'a rash',
  Sick: 'feeling or being sick',
  SickFeeling: 'feeling sick (nausea)',
  Tiredness: 'general tiredness',
  Temperature: 'a high temperature',
  TemperatureShiver: 'a high temperature, or feeling hot and shivery',
  Unwell: 'generally feeling unwell'
}

/**
 * @import { Country as CountryData } from 'countries-and-timezones'
 */
