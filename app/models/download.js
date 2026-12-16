import xlsx from 'json-as-xlsx'

import { DownloadFormat, DownloadType } from '../enums.js'
import { Programme, School, Session, Vaccination } from '../models.js'
import { convertObjectToIsoDate, formatDate, today } from '../utils/date.js'

/**
 * @typedef {object} DownloadOptions
 * @property {DownloadType} [type] - Download type
 * @property {DownloadFormat} [format] - Downloaded file format
 * @property {number|string} [academicYear] - Academic year
 * @property {string} [programmeType] - Programme type
 * @property {object} [startAt_] - Date to start from (from `dateInput`)
 * @property {object} [endAt_] - Date to end at (from `dateInput`)
 * @property {string} [school_id] - School ID
 * @property {string} [session_id] - Session ID
 */

/**
 * Get date from `dateInput` object
 *
 * @param {object} [object] - `dateInput` object
 * @returns {Date|undefined} Date
 */
const getDate = (object) =>
  object?.year ? convertObjectToIsoDate(object) : undefined

/**
 * @class Download
 *
 * Describes a file to generate from records in the given context. Downloads
 * are returned straight away, so are not saved to session data.
 */
export class Download {
  /**
   * @param {DownloadOptions} options - Options
   * @param {object} [context] - Context
   */
  constructor(options, context) {
    this.context = context
    this.type = options?.type || DownloadType.Report
    this.format = options?.format || DownloadFormat.CSV
    this.academicYear = options?.academicYear && Number(options.academicYear)
    this.programmeType = options?.programmeType
    this.startAt = getDate(options?.startAt_)
    this.endAt = getDate(options?.endAt_)
    this.school_id = options?.school_id
    this.session_id = options?.session_id
  }

  /**
   * Get programme
   *
   * @returns {Programme|undefined} Programme
   */
  get programme() {
    return Programme.findAll(this.context)?.find(
      (programme) => programme.type === this.programmeType
    )
  }

  /**
   * Get school
   *
   * @returns {School|undefined} School
   */
  get school() {
    return this.school_id && School.findOne(this.school_id, this.context)
  }

  /**
   * Get session
   *
   * @returns {Session|undefined} Session
   */
  get session() {
    return this.session_id && Session.findOne(this.session_id, this.context)
  }

  /**
   * Get name
   *
   * @returns {string} Name
   */
  get name() {
    const createdAt = formatDate(today(), { dateStyle: 'long' })

    switch (true) {
      case this.type === DownloadType.Moves:
        return `School moves (${createdAt})`
      case this.type === DownloadType.Report:
        return `${this.programme?.name || 'All'} vaccination records (${createdAt})`
      case this.type === DownloadType.Session && !!this.session:
        return `Session spreadsheet for ${this.session.shortName}`
      case this.type === DownloadType.Session && !!this.school:
        return `Session spreadsheet for ${this.school.name}`
      case this.type === DownloadType.Session:
        return 'Session spreadsheet'
      default:
        return `${this.type} (${createdAt})`
    }
  }

  /**
   * Get vaccinations to include in download
   *
   * @returns {Array<Vaccination>} Vaccinations
   */
  get vaccinations() {
    let vaccinations = Vaccination.findAll(this.context) || []

    if (this.programmeType) {
      vaccinations = vaccinations.filter(
        ({ programme }) => programme?.type === this.programmeType
      )
    }

    if (this.academicYear) {
      vaccinations = vaccinations.filter(
        (vaccination) => vaccination.academicYear === this.academicYear
      )
    }

    if (this.startAt) {
      vaccinations = vaccinations.filter(
        ({ createdAt }) => createdAt && createdAt >= this.startAt
      )
    }

    if (this.endAt) {
      vaccinations = vaccinations.filter(
        ({ createdAt }) => createdAt && createdAt <= this.endAt
      )
    }

    if (this.session_id) {
      vaccinations = vaccinations.filter(
        (vaccination) => vaccination.session_id === this.session_id
      )
    } else if (this.school_id) {
      vaccinations = vaccinations.filter(
        (vaccination) => vaccination.school_id === this.school_id
      )
    }

    return vaccinations
  }

  /**
   * Get CarePlus XLSX data
   *
   * @returns {Array} XLSX data
   */
  get carePlus() {
    return [
      {
        sheet: 'Vaccinations',
        columns: [
          { label: 'NHSNumber', value: 'nhsn' },
          { label: 'Surname', value: 'lastName' },
          { label: 'Firstname', value: 'firstName' },
          {
            label: 'DateOfBirth',
            value: (row) =>
              formatDate(row.dob, {
                timeStyle: 'short'
              })
          },
          { label: 'Address_Line1', value: 'address_line1' },
          { label: 'PersonGivingConsent', value: 'parent' },
          { label: 'Ethnicity', value: 'ethnicity' },
          {
            label: 'DateAttended',
            value: (row) =>
              formatDate(row.date, {
                dateStyle: 'short'
              })
          },
          {
            label: 'TimeAttended',
            value: (row) =>
              formatDate(row.time, {
                timeStyle: 'short'
              })
          },
          { label: 'VenueType', value: 'location_type' },
          { label: 'VenueCode', value: 'location_urn' },
          { label: 'StaffType', value: 'user_role' },
          { label: 'StaffCode', value: 'user_code' },
          { label: 'Attended', value: 'attended' },
          { label: 'ReasonNOTAttended', value: 'non_attendance' },
          {
            label: 'SuspensionEndDate',
            value: (row) =>
              formatDate(row.batch_expiry, {
                timeStyle: 'short'
              })
          },
          { label: 'Vaccine1', value: 'vaccine_type' },
          { label: 'Dose1', value: 'sequence' },
          { label: 'ReasonNOTGiven1', value: 'refusal' },
          { label: 'Site1', value: 'site' },
          { label: 'Manufacture', value: 'vaccine_manufacturer' },
          { label: 'BatchNO1', value: 'batch_id' }
        ],
        content: this.vaccinations.map((vaccination) => ({
          nhsn: vaccination.patient?.nhsn,
          lastName: vaccination.patient?.lastName,
          firstName: vaccination.patient?.firstName,
          dob: vaccination.patient?.dob,
          address_line1: vaccination.patient?.address?.addressLine1,
          contact: vaccination.patient?.contactRelationships[0]?.fullName,
          ethnicity: '',
          date: vaccination.createdAt,
          time: vaccination.createdAt,
          location_type: 'SC',
          location_urn: vaccination.school_id,
          user_role: '',
          user_code: '',
          attended: vaccination.wasGiven ? 'Y' : 'N',
          non_attendance: '',
          batch_expiry: vaccination.batch?.expiry,
          sequence: vaccination.sequence,
          refusal: !vaccination.wasGiven ? vaccination.outcome : '',
          batch_id: vaccination.batch_id,
          // FIX: Resolve Getters from Vaccination model
          site: vaccination.injectionSite,
          vaccine_type: vaccination.vaccine?.type,
          vaccine_manufacturer: vaccination.vaccine?.manufacturer
        }))
      }
    ]
  }

  /**
   * Get CSV definition
   *
   * @returns {string} CSV data
   * @todo Use Mavis CSV export headers
   */
  get csv() {
    const headers = [
      'NHS_NUMBER',
      'PERSON_FORENAME',
      'PERSON_SURNAME',
      'PERSON_DOB',
      'PERSON_GENDER_CODE',
      'PERSON_POSTCODE',
      'SCHOOL_NAME',
      'school_id',
      'REASON_NOT_VACCINATED',
      'DATE_OF_VACCINATION',
      'VACCINE_GIVEN',
      'BATCH_NUMBER',
      'BATCH_EXPIRY_DATE',
      'ANATOMICAL_SITE',
      'VACCINATED',
      'PERFORMING_PROFESSIONAL'
    ]
    const rows = this.vaccinations.map((vaccination) =>
      headers
        .map((header) => {
          const value = {
            NHS_NUMBER: vaccination.patient?.nhsn,
            PERSON_FORENAME: vaccination.patient?.firstName,
            PERSON_SURNAME: vaccination.patient?.lastName,
            PERSON_DOB: vaccination.patient?.dob,
            PERSON_GENDER_CODE: vaccination.patient?.gender,
            PERSON_POSTCODE: vaccination.patient?.postalCode,
            SCHOOL_NAME: vaccination.location,
            school_id: vaccination.school_id,
            REASON_NOT_VACCINATED: !vaccination.wasGiven
              ? vaccination.outcome
              : '',
            DATE_OF_VACCINATION: vaccination.createdAt,
            VACCINE_GIVEN: vaccination.vaccine?.brand,
            BATCH_NUMBER: vaccination.batch_id,
            BATCH_EXPIRY_DATE: vaccination.batch?.expiry,
            ANATOMICAL_SITE: vaccination.injectionSite,
            VACCINATED: vaccination.wasGiven ? 'Y' : 'N',
            PERFORMING_PROFESSIONAL: vaccination.createdBy?.fullName
          }[header]

          return `"${(value || '').toString().replace(/"/g, '""')}"`
        })
        .join(',')
    )

    return [headers.join(','), ...rows].join('\n')
  }

  /**
   * Get school moves CSV data
   *
   * Confirmed school moves are not stored by the prototype, so this only
   * includes column headers.
   *
   * @returns {string} CSV data
   */
  get movesCsv() {
    return [
      'NHS_NUMBER',
      'PERSON_FORENAME',
      'PERSON_SURNAME',
      'PERSON_DOB',
      'OLD_SCHOOL_URN',
      'NEW_SCHOOL_URN',
      'MOVED_AT'
    ].join(',')
  }

  /**
   * Create file
   *
   * @returns {object} File buffer, name and mime type
   */
  createFile() {
    const { name } = this

    let buffer
    let extension
    let mimetype
    switch (true) {
      case this.type === DownloadType.Moves:
        buffer = Buffer.from(this.movesCsv)
        extension = 'csv'
        mimetype = 'text/csv'
        break
      case this.format === DownloadFormat.CarePlus:
        // @ts-ignore
        buffer = xlsx(this.carePlus, { name, writeOptions: { type: 'buffer' } })
        extension = 'xlsx'
        mimetype = 'application/octet-stream'
        break
      default:
        buffer = Buffer.from(this.csv)
        extension = 'csv'
        mimetype = 'text/csv'
    }

    return { buffer, fileName: `${name}.${extension}`, mimetype }
  }
}
