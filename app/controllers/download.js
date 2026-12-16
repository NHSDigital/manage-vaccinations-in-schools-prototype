import { AcademicYear, DownloadType } from '../enums.js'
import { Download, Programme, Team } from '../models.js'

/**
 * Download types, keyed by URL slug
 *
 * @type {{ [slug: string]: DownloadType }}
 */
const downloadTypes = {
  cohort: DownloadType.Cohort,
  moves: DownloadType.Moves,
  report: DownloadType.Report,
  session: DownloadType.Session
}

export const downloadController = {
  /**
   * @param {string} [type] - Download type slug (else taken from URL)
   * @returns {RequestHandler<Record<string, string>>} Request handler
   */
  readForm(type) {
    return (request, response, next) => {
      const { school_id, session_id } = request.params
      const { data, referrer } = request.session
      const { __ } = response.locals
      const slug = type || request.params.type

      response.locals.formView = slug
      response.locals.download = new Download(
        { type: downloadTypes[slug], school_id, session_id },
        data
      )

      // Report downloads go back to type selection; others go back to referrer
      response.locals.paths = { back: type ? referrer : '/reports/download' }

      const academicYearKeys = Object.keys(AcademicYear)
      const mostRecentYear = academicYearKeys[academicYearKeys.length - 1]

      response.locals.academicYearItems = Object.entries(AcademicYear).map(
        ([value, text]) => ({
          text,
          value,
          checked: value === mostRecentYear
        })
      )

      response.locals.programmeTypeItems = Programme.findAll(data)
        ?.filter((programme) => !programme.isHidden)
        .map((programme) => ({
          text: programme.name,
          value: programme.type
        }))

      response.locals.recordOfflineItems = [
        {
          text: __('download.canRecordOffline.yes.label'),
          value: true
        },
        {
          text: __('download.canRecordOffline.no.label'),
          value: false
        }
      ]

      response.locals.teamItems = Team.findAll(data)?.map((team) => ({
        text: team.name,
        value: team.id
      }))

      return next()
    }
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  showForm(request, response) {
    const { formView } = response.locals

    return response.render(`download/form/${formView}`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  download(request, response) {
    const { data } = request.session
    const { type, school_id, session_id } = response.locals.download

    const download = new Download(
      { ...request.body.download, type, school_id, session_id },
      data
    )

    // Generate and return file
    const { buffer, fileName, mimetype } = download.createFile()

    // Clean up session data
    delete data.download

    response.header('Content-Type', mimetype)
    response.header('Content-disposition', `attachment; filename=${fileName}`)

    return response.end(buffer)
  }
}

/**
 * @import { RequestHandler } from 'express'
 */
