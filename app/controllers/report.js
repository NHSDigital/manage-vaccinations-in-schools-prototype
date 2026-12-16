import { DownloadType } from '../enums.js'
import { Programme, Vaccination } from '../models.js'
import { getCurrentAcademicYear } from '../utils/date.js'
import { saveAndRedirect } from '../utils/redirect.js'
import { formatYearGroup } from '../utils/string.js'
import { getFilterParams } from '../utils/url.js'

export const reportController = {
  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  readAll(request, response, next) {
    const { gender, yearGroup } = request.query
    const programme_id = String(request.query.programme_id || 'flu')
    const { data } = request.session
    const { team } = response.locals

    const programmes = Programme.findAll(data)
      ?.filter((programme) => !programme.isHidden)
      .sort((a, b) => a.name.localeCompare(b.name))

    let vaccinations = Vaccination.findAll(data) || []

    // Convert year groups query into an array of numbers
    let yearGroups
    if (yearGroup) {
      yearGroups = Array.isArray(yearGroup) ? yearGroup : [yearGroup]
      yearGroups = yearGroups.map((year) => Number(year))
    }

    // Convert gender query into an array of strings
    let genders
    if (gender) {
      genders = Array.isArray(gender) ? gender : [gender]
      genders = genders.map((gender) => String(gender))
    }

    // Filter by programme
    vaccinations = vaccinations.filter(
      (vaccination) => vaccination.programme_id === programme_id
    )

    // Filter by gender
    if (gender) {
      vaccinations = vaccinations.filter((vaccination) =>
        genders.some((gender) => vaccination.patient?.gender === gender)
      )
    }

    // Filter by year group
    if (yearGroup) {
      vaccinations = vaccinations.filter((vaccination) =>
        yearGroups.some(
          (yearGroup) => vaccination.patient?.yearGroup === yearGroup
        )
      )
    }

    response.locals.vaccinations = vaccinations

    // Programme filter options
    response.locals.programmeItems = programmes.map((programme) => ({
      text: programme.name,
      value: programme.id,
      checked: programme_id === programme.id
    }))

    // Year group filter options, covering all the team’s schools
    const programme = Programme.findOne(programme_id, data)
    response.locals.yearGroupItems = team
      .getYearGroupsForProgramme(
        programme,
        getCurrentAcademicYear(),
        team.hasSenSchools
      )
      .map((yearGroup) => ({
        text: formatYearGroup(yearGroup),
        value: yearGroup,
        checked: yearGroups?.includes(yearGroup) ?? false
      }))

    // Clean up session data
    delete data.gender
    delete data.programme_id
    delete data.yearGroup

    return next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  show(request, response) {
    const view = request.params.view || 'vaccinations'

    return response.render(`report/${view}`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  list(request, response) {
    return saveAndRedirect(request, response, '/reports/vaccinations')
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  showDownload(request, response) {
    const { __ } = response.locals

    response.locals.typeItems = [
      { text: DownloadType.Cohort, value: 'cohort' },
      { text: DownloadType.Report, value: 'report' }
    ].map((item) => ({
      ...item,
      hint: __(`report.download.type.hint.${item.text}`)
    }))

    return response.render('report/download')
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  updateDownload(request, response) {
    const type = request.body.download?.type
    const next = type ? `/reports/download/${type}` : '/reports/download'

    return saveAndRedirect(request, response, next)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  filterList(request, response) {
    const view = request.params.view || 'vaccinations'

    const params = getFilterParams(
      request,
      ['programme_id'],
      ['gender', 'yearGroup']
    )

    return saveAndRedirect(request, response, `/reports/${view}?${params}`)
  }
}

/**
 * @import { RequestHandler } from 'express'
 */
