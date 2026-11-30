import { Team } from '../models.js'
import { saveAndRedirect } from '../utils/redirect.js'

export const teamController = {
  /**
   * @type {RequestParamHandler}
   */
  read(request, response, next, team_id) {
    const { view } = request.params
    const { __ } = response.locals

    const team = Team.findOne(team_id, request.session.data)
    response.locals.team = team

    response.locals.navigationItems = [
      'contact',
      ...(team.canHaveSubteams ? ['subteams'] : []),
      ...(team.isSAIS ? ['year-groups'] : []),
      'clinics',
      'schools',
      'sessions'
    ].map((item) => ({
      text: __(`team.${item}.title`),
      href: !view?.includes(item) && `${team.uri}/${item}`,
      current: view?.includes(item)
    }))

    next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  redirect(request, response) {
    const { team_id } = request.params

    return saveAndRedirect(request, response, `${team_id}/contact`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  show(request, response) {
    const view = request.params.view || 'show'
    const { team } = response.locals

    // Only SAIS teams can have subteams
    if (view === 'subteams' && !team.canHaveSubteams) {
      return response.redirect(`${team.uri}/contact`)
    }

    return response.render(`team/${view}`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  readForm(request, response, next) {
    const { view } = request.params
    const { team } = response.locals

    const referrers = {
      contact: `${team.uri}/contact`,
      'school-sessions': `${team.uri}/sessions`,
      'clinic-sessions': `${team.uri}/sessions`
    }

    response.locals.paths = {
      back: referrers[view],
      next: referrers[view]
    }

    return next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  showForm(request, response) {
    const view = request.params.view || 'contact'

    return response.render(`team/form/${view}`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  updateForm(request, response) {
    const { team_id } = request.params
    const { data } = request.session
    const { __, paths } = response.locals

    // Clean up session data
    delete data.team

    // Update session data
    Team.update(team_id, request.body.team, data)

    request.flash('success', __(`team.edit.success`))

    return saveAndRedirect(request, response, paths.next)
  }
}

/**
 * @import { RequestHandler, RequestParamHandler } from 'express'
 */
