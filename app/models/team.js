import { fakerEN_GB as faker } from '@faker-js/faker'
import prototypeFilters from '@x-govuk/govuk-prototype-filters'

import {
  AcademicYear,
  CommissionedYearGroupValues,
  TeamDefaults,
  TeamType
} from '../enums.js'
import {
  Clinic,
  CommissionedProgramme,
  Programme,
  School,
  Subteam
} from '../models.js'
import { getCurrentAcademicYear, getLatestAcademicYear } from '../utils/date.js'
import { stringToBoolean } from '../utils/string.js'

import { BaseModel } from './base.js'

/**
 * @typedef {BaseModelOptions & object} TeamOptions
 * @property {string} [id] - Team ID
 * @property {TeamType} [type] - Team type
 * @property {string} [ods] - ODS code
 * @property {string} [name] - Full name
 * @property {string} [email] - Email address
 * @property {string} [tel] - Phone number
 * @property {string} [privacyPolicyUrl] - Privacy policy URL
 * @property {number} [sessionOpenWeeks] - Weeks before request consent
 * @property {number} [sessionReminderWeeks] - Weeks before send first reminder
 * @property {boolean} [hasSchoolSessionRegistration] - Should school sessions have registration
 * @property {number} [clinicNasalSprayDuration] - Minutes to allocate each nasal spray
 * @property {number} [clinicInjectionDuration] - Minutes to allocate each injection
 * @property {boolean} [hasClinicSessionRegistration] - Should clinic sessions have registration
 * @property {Record<number, Record<string, Array<CommissionedYearGroupNames>>>} [commissionedYearGroups] - Extra year groups commissioned, keyed by academic year then programme ID
 */

/**
 * @class Team
 */
export class Team extends BaseModel {
  static contextKey = 'teams'
  static identifierKey = 'id'
  static ns = 'team'

  /**
   * @param {TeamOptions} options - Options
   * @param {object} [context] - Context
   */
  constructor(options, context) {
    super(options, context)

    this.context = context
    this.id = options?.id || faker.helpers.replaceSymbols('###')
    this.type = options?.type || TeamType.SAIS
    this.ods = options?.ods || faker.helpers.replaceSymbols('???')
    this.name = options?.name
    this.email = options?.email
    this.tel = options?.tel
    this.privacyPolicyUrl = options?.privacyPolicyUrl
    this.sessionOpenWeeks =
      Number(options?.sessionOpenWeeks) || TeamDefaults.SessionOpenWeeks
    this.sessionReminderWeeks =
      Number(options?.sessionReminderWeeks) || TeamDefaults.SessionReminderWeeks
    this.hasSchoolSessionRegistration =
      stringToBoolean(options.hasSchoolSessionRegistration) ??
      TeamDefaults.SchoolSessionRegistration
    this.clinicNasalSprayDuration =
      Number(options?.clinicNasalSprayDuration) ||
      TeamDefaults.NasalSprayDuration
    this.clinicInjectionDuration =
      Number(options?.clinicInjectionDuration) || TeamDefaults.InjectionDuration
    this.hasClinicSessionRegistration =
      stringToBoolean(options.hasClinicSessionRegistration) ??
      TeamDefaults.ClinicSessionRegistration
    this.commissionedYearGroups = options?.commissionedYearGroups || {}
  }

  /**
   * Is a SAIS team
   *
   * @returns {boolean} Is a SAIS team
   */
  get isSAIS() {
    return this.type === TeamType.SAIS
  }

  /**
   * Can have subteams (only SAIS teams can)
   *
   * @returns {boolean} Can have subteams
   */
  get canHaveSubteams() {
    return this.isSAIS
  }

  /**
   * Get subteams
   *
   * @returns {Array<Subteam>} Subteams
   */
  get subteams() {
    if (!this.canHaveSubteams) {
      return []
    }

    return Subteam.findAll(this.context)
      .filter((subteam) => subteam.team_id === this.id)
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  /**
   * Has subteams
   *
   * @returns {boolean} Has subteams
   */
  get hasSubteams() {
    return this.subteams.length > 0
  }

  /**
   * Get clinics
   *
   * Includes clinics assigned to any of this team’s subteams
   *
   * @returns {Array<Clinic>|undefined} Clinics
   */
  get clinics() {
    try {
      return Clinic.findAll(this.context)
        .filter((clinic) => clinic.team_id === this.id)
        .sort((a, b) => a.name.localeCompare(b.name))
    } catch (error) {
      console.error('Team.clinics', error.message)
    }
  }

  /**
   * Get schools
   *
   * Includes schools assigned to any of this team’s subteams
   *
   * @returns {Array<School>|undefined} Schools
   */
  get schools() {
    try {
      return School.findAll(this.context)
        .filter((school) => !['888888', '999999'].includes(school.id))
        .filter((school) => school.team_ids.includes(this.id))
        .sort((a, b) => a.name.localeCompare(b.name))
    } catch (error) {
      console.error('Team.schools', error.message)
    }
  }

  /**
   * Does this team work with any SEN schools?
   *
   * @returns {boolean} Has SEN schools
   */
  get hasSenSchools() {
    return this.schools.some((school) => school.isSen)
  }

  /**
   * Get SAIS team that works with a school team
   *
   * Includes schools assigned to any of this team’s subteams
   *
   * @returns {Team|undefined} Team
   */
  get saisTeam() {
    if (!this.isSAIS) {
      return this.schools[0].team
    }
  }

  /**
   * Get extra year groups commissioned for a programme in an academic year
   *
   * A team’s choices carry forward into later academic years until they are
   * changed, so this uses the choices from the latest academic year (up to
   * and including the one given) that has any for the programme. Changing
   * the choices for one academic year doesn’t affect earlier ones.
   *
   * @param {string} programme_id - Programme ID
   * @param {number} [academicYear] - Academic year
   * @returns {Array<CommissionedYearGroupNames>} Commissioned year groups
   */
  getCommissionedYearGroups(
    programme_id,
    academicYear = getCurrentAcademicYear()
  ) {
    const academicYearsWithChoices = Object.keys(this.commissionedYearGroups)
      .map(Number)
      .filter((year) => year <= academicYear)
      .filter((year) => this.commissionedYearGroups[year][programme_id])
      .sort((a, b) => b - a)

    if (academicYearsWithChoices.length === 0) {
      return []
    }

    const latestAcademicYear = academicYearsWithChoices[0]

    return this.commissionedYearGroups[latestAcademicYear][programme_id]
  }

  /**
   * Get all year groups this team vaccinates for a programme in an academic
   * year: the standard SAIS year groups plus any extra commissioned ones
   *
   * SEN schools can vaccinate in later year groups for some programmes, so
   * callers ask for these when the year groups are for an SEN school, or for
   * lists covering all the team’s schools when any of them are SEN schools.
   *
   * @param {Programme} programme - Programme
   * @param {number} [academicYear] - Academic year
   * @param {boolean} [includeSenYearGroups] - Include year groups that only SEN schools vaccinate in
   * @returns {Array<number>} Year groups
   */
  getYearGroupsForProgramme(
    programme,
    academicYear = getCurrentAcademicYear(),
    includeSenYearGroups = false
  ) {
    // Start with the programme's standard year groups
    const standardYearGroups = programme.yearGroups || []

    // If the team has been commissioned for extra year groups beyond the
    // standard SAIS specification, add those
    const extraYearGroups = this.getCommissionedYearGroups(
      programme.id,
      academicYear
    ).flatMap((option) => CommissionedYearGroupValues[option])

    // If asked, add the year groups that only SEN schools vaccinate in for
    // this programme (if any)
    const senYearGroups = includeSenYearGroups ? programme.senYearGroups : []

    const allYearGroups = new Set([
      ...standardYearGroups,
      ...extraYearGroups,
      ...senYearGroups
    ])

    return [...allYearGroups].sort((a, b) => a - b)
  }

  /**
   * Get all year groups this team vaccinates for any programme in an
   * academic year
   *
   * @param {number} [academicYear] - Academic year
   * @param {boolean} [includeSenYearGroups] - Include year groups that only SEN schools vaccinate in
   * @returns {Array<number>} Year groups
   */
  getYearGroupsForAllProgrammes(
    academicYear = getCurrentAcademicYear(),
    includeSenYearGroups = false
  ) {
    const allYearGroups = new Set()

    for (const programme of Programme.findAll(this.context)) {
      for (const yearGroup of this.getYearGroupsForProgramme(
        programme,
        academicYear,
        includeSenYearGroups
      )) {
        allYearGroups.add(yearGroup)
      }
    }

    return [...allYearGroups].sort((a, b) => a - b)
  }

  /**
   * Get the academic year that commissioned year groups are shown and changed
   * for
   *
   * This is the current academic year, or the next one once its preparation
   * period starts on 1 August. Teams can’t change the current academic year
   * during August.
   *
   * @returns {number} Academic year
   */
  get commissionedYearGroupsAcademicYear() {
    return getLatestAcademicYear()
  }

  /**
   * Get programmes this team can be commissioned to vaccinate extra year
   * groups for, with the choices for the academic year being changed
   *
   * @returns {Array<CommissionedProgramme>} Commissioned programmes
   */
  get commissionedProgrammes() {
    if (!this.isSAIS) {
      return []
    }

    return Programme.findAll(this.context)
      .filter((programme) => programme.hasCommissionableYearGroups)
      .map(
        (programme) =>
          new CommissionedProgramme({
            team: this,
            programme,
            academicYear: this.commissionedYearGroupsAcademicYear
          })
      )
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
          switch (prop) {
            case 'sessionOpenWeeks': {
              const weeks = prototypeFilters.plural(
                this.sessionOpenWeeks,
                'week'
              )
              return `Send ${weeks} before first session`
            }
            case 'sessionReminderWeeks': {
              const weeks = prototypeFilters.plural(
                this.sessionReminderWeeks,
                'week'
              )
              return `Send ${weeks} before each session`
            }
            case 'nasalSprayDuration':
              return prototypeFilters.plural(
                this.clinicNasalSprayDuration,
                'minute'
              )
            case 'injectionDuration':
              return prototypeFilters.plural(
                this.clinicInjectionDuration,
                'minute'
              )
            case 'commissionedYearGroupsAcademicYear':
              return AcademicYear[this.commissionedYearGroupsAcademicYear]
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
    return `/teams/${this.id}`
  }
}

/**
 * @import { CommissionedYearGroupNames } from '../enums.js'
 * @import { BaseModelOptions } from './base.js'
 */
