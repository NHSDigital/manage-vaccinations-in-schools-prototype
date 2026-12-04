import { AcademicYear, CommissionedYearGroupValues } from '../enums.js'
import { formatYearGroup, formatYearGroups } from '../utils/string.js'

/**
 * @typedef {object} CommissionedProgrammeOptions
 * @property {Team} team - SAIS team
 * @property {Programme} programme - Programme
 * @property {number} academicYear - Academic year
 */

/**
 * The year groups a SAIS team is commissioned to vaccinate for a given programme
 * in a given academic year
 *
 * Note: class instances are not stored on the context.
 *
 * @class CommissionedProgramme
 */
export class CommissionedProgramme {
  /**
   * @param {CommissionedProgrammeOptions} options - Options
   */
  constructor(options) {
    this.team = options.team
    this.programme = options.programme
    this.academicYear = options.academicYear
  }

  /**
   * Get programme name
   *
   * @returns {string} Programme name
   */
  get programmeName() {
    return this.programme.name
  }

  /**
   * Get extra year groups options available for this programme
   *
   * @returns {Array<CommissionedYearGroupNames>} Available options
   */
  get availableOptions() {
    return this.programme.commissionableYearGroups
  }

  /**
   * Get extra year groups options chosen by the team
   *
   * @returns {Array<CommissionedYearGroupNames>} Chosen options
   */
  get chosenOptions() {
    return this.team.getCommissionedYearGroups(
      this.programme.id,
      this.academicYear
    )
  }

  /**
   * Get extra year groups chosen by the team
   *
   * @returns {Array<number>} Extra year groups
   */
  get extraYearGroups() {
    return this.chosenOptions
      .flatMap((option) => CommissionedYearGroupValues[option])
      .sort((a, b) => a - b)
  }

  /**
   * Get all year groups the team vaccinates for this programme
   *
   * @returns {Array<number>} Year groups
   */
  get yearGroups() {
    return this.team.getYearGroupsForProgramme(
      this.programme,
      this.academicYear
    )
  }

  /**
   * Get formatted values
   *
   * @returns {object} Formatted values
   */
  get formatted() {
    const { senYearGroups } = this.programme

    return {
      academicYear: AcademicYear[this.academicYear],
      standardYearGroups: formatYearGroups(this.programme.yearGroups),
      lastSenYearGroup:
        senYearGroups.length > 0
          ? formatYearGroup(Math.max(...senYearGroups))
          : undefined,
      yearGroups: formatYearGroups(this.yearGroups)
    }
  }

  /**
   * Get URI
   *
   * @returns {string} URI
   */
  get uri() {
    return `${this.team.uri}/year-groups/${this.programme.id}`
  }
}

/**
 * @import { CommissionedYearGroupNames } from '../enums.js'
 * @import { Programme } from './programme.js'
 * @import { Team } from './team.js'
 */
