import wizard from '@x-govuk/govuk-prototype-wizard'

import {
  UploadFormat,
  UploadRecordResolution,
  UploadStatus,
  UploadType
} from '../enums.js'
import { Upload } from '../models.js'
import { getDateValueDifference, today } from '../utils/date.js'
import { deleteUploadMoves } from '../utils/moves.js'
import { getResults, getPagination } from '../utils/pagination.js'
import { saveAndRedirect } from '../utils/redirect.js'
import { formatYearGroup } from '../utils/string.js'
import {
  getUploadOutcome,
  processUpload,
  resolveUploadRecord
} from '../utils/upload.js'
import { getFilterParams } from '../utils/url.js'

export const uploadController = {
  /**
   * @type {RequestParamHandler}
   */
  read(request, response, next, upload_id) {
    response.locals.upload = Upload.findOne(upload_id, request.session.data)

    next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  readAll(request, response, next) {
    const { data } = request.session
    const { account } = response.locals

    const uploads = Upload.findAll(data)
      .filter((upload) => upload.isVisibleTo(account))
      // Don’t show uploads with requested status
      .filter((upload) => upload.status !== UploadStatus.Requested)

    if (account.isSchoolUser && uploads.length === 0) {
      return response.redirect('/uploads/guides')
    }

    // Don’t show requested status filter
    response.locals.TeamUploadStatus = Object.values(
      response.app.locals.TeamUploadStatus
    ).filter((status) => status !== UploadStatus.Requested)

    response.locals.uploads = uploads

    return next()
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  show(request, response) {
    const view = request.params.view || 'show'
    const { account, upload } = response.locals

    if (!upload?.isVisibleTo(account)) {
      return response.redirect('/uploads')
    }

    if (view === 'show' && account.isSchoolUser) {
      return response.render(`upload/show-class-list`)
    }

    return response.render(`upload/${view}`)
  },

  /**
   * List records in a part of an upload’s review screen, with the changes
   * approving it would make (or, once approved, the changes it made)
   *
   * @type {RequestHandler<Record<string, string>>}
   */
  listRecords(request, response) {
    const { __, account, upload } = response.locals

    if (!upload?.isVisibleTo(account)) {
      return response.redirect('/uploads')
    }

    const { section } = request.query
    let { tab } = request.query

    // Child records have a tab for each outcome, school moves a tab for each
    // type of move, and parent contacts a tab for new, updated and archived
    // contacts.
    // Once all the issues in an approved upload have been reviewed, there are
    // no possible duplicates or records with changes left, so no tabs for them.
    const isReviewed = (value) =>
      upload.status === UploadStatus.Approved &&
      ['possibleDuplicate', 'changesToReview'].includes(value) &&
      upload.summary.childRecords[value] === 0
    const outcomes = ['new', 'updated', 'possibleDuplicate', 'changesToReview']

    const tabsBySection = {
      childRecords: {
        tabs: outcomes.filter((value) => !isReviewed(value)),
        counts: upload.summary.childRecords,
        labels: 'upload.records.tabs'
      },
      schoolMoves: {
        tabs: upload.moveTypes,
        counts: upload.summary.schoolMoves,
        labels: 'upload.records.types'
      },
      parentContacts: {
        tabs: ['added', 'updated', 'archived'],
        counts: upload.summary.parentContacts,
        labels: 'upload.records.types'
      }
    }

    if (tabsBySection[section]) {
      const { tabs, counts, labels } = tabsBySection[section]

      if (!tabs.includes(tab)) {
        tab = tabs.find((value) => counts[value] > 0) || tabs[0]
      }

      response.locals.tab = tab
      response.locals.tabItems = tabs.map((value) => ({
        text: __(`${labels}.${value}`),
        href:
          value !== tab &&
          `${upload.uri}/records?section=${section}&tab=${value}`,
        current: value === tab,
        badge: { text: String(counts[value]) }
      }))
    }

    const changes = upload.findSectionChanges(section, tab)

    response.locals.section = section
    response.locals.results = getResults(changes, request.query, 40)
    response.locals.pages = getPagination(changes, request.query, 40)

    return response.render('upload/records')
  },

  /**
   * Resolve a close match in an approved upload: accept the changes, keep
   * the record in Mavis, or keep both
   *
   * @type {RequestHandler<Record<string, string>>}
   */
  resolveRecord(request, response) {
    const { patient_uuid } = request.params
    const { decision } = request.body
    const { data } = request.session
    const { __, account, upload } = response.locals

    const record = upload.findRecord(patient_uuid)
    const resolution = {
      accept: UploadRecordResolution.Accepted,
      reject: UploadRecordResolution.Rejected,
      keepBoth: UploadRecordResolution.KeptBoth
    }[decision]

    const canResolve =
      account.can('resolve', upload) &&
      record?.isOutstanding &&
      resolution &&
      (resolution !== UploadRecordResolution.KeptBoth || record.canKeepBoth)

    if (canResolve) {
      resolveUploadRecord(upload, record, resolution, data)

      request.flash(
        'success',
        __(`upload.resolve.${decision}.success`, {
          name: record.patient.fullName
        })
      )
    }

    return saveAndRedirect(
      request,
      response,
      request.get('Referrer') || upload.uri
    )
  },

  /**
   * Resolve school moves in an approved upload: confirm or ignore one move,
   * or all moves of a type (for example, all children leaving the school)
   *
   * @type {RequestHandler<Record<string, string>>}
   */
  resolveMoves(request, response) {
    const { move_uuid } = request.params
    const { decision, type } = request.body
    const { data } = request.session
    const { __, __mf, account, upload } = response.locals

    const moves = move_uuid
      ? upload.moves.filter(({ uuid }) => uuid === move_uuid)
      : upload.findSectionChanges('schoolMoves', type).map(({ move }) => move)

    if (account.can('resolve', upload) && moves.length > 0) {
      for (const move of moves) {
        if (decision === 'ignore') {
          move.ignore(move.uuid, data)
        } else {
          move.switch(move.uuid, data)
        }
      }

      request.flash(
        'success',
        move_uuid
          ? __(`move.${decision}.success`, { move: moves[0] })
          : __mf(`upload.resolveMoves.${decision}.success`, {
              count: moves.length
            })
      )
    }

    return saveAndRedirect(
      request,
      response,
      request.get('Referrer') || upload.uri
    )
  },

  /**
   * Confirm continuing with an upload with an error, rather than uploading a
   * corrected file
   *
   * @type {RequestHandler<Record<string, string>>}
   */
  showContinue(request, response) {
    const { account, upload } = response.locals

    if (!account.can('replace', upload) || !account.can('approve', upload)) {
      return response.redirect(upload.uri)
    }

    return response.render('upload/continue')
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  showGuide(request, response) {
    const view = request.params.view || 'index'

    response.locals.view = view

    return response.render(`upload/guides/${view}`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  list(request, response) {
    const { status, type } = request.query
    const { data } = request.session
    const { account, uploads } = response.locals

    let results = uploads

    // Filter by status (as shown to the type of user)
    if (status) {
      const statuses = Array.isArray(status) ? status : [status]
      results = results.filter((upload) =>
        statuses.includes(upload.statusFor(account))
      )
    }

    // Filter by type
    if (type && type !== 'none') {
      results = results.filter((upload) => upload.type === type)
    }

    // Sort
    results = results.sort((a, b) =>
      getDateValueDifference(b.createdAt, a.createdAt)
    )

    // Results
    response.locals.results = getResults(results, request.query, 40)
    response.locals.pages = getPagination(results, request.query, 40)

    // Clean up session data
    delete data.status
    delete data.type

    return response.render(`upload/list`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  filterList(request, response) {
    const params = getFilterParams(request, ['type'], ['status'])

    return saveAndRedirect(request, response, `/uploads?${params}`)
  },

  /**
   * @param {string} type - Form type
   * @returns {RequestHandler<Record<string, string>>} Request handler
   */
  action(type) {
    return (request, response) => {
      const { upload } = response.locals
      let paths

      if (type === 'bulk remove relationships') {
        paths = { back: `${upload.uri}/bulk-remove-relationships` }
      }

      response.render('upload/action', { paths, type })
    }
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  new(request, response) {
    const { programme_id } = request.params
    let { type, school_id } = request.query
    const { data } = request.session
    const { account } = response.locals

    type = account.isSchoolUser ? UploadType.School : type

    const upload = Upload.create(
      {
        createdAt: today(),
        createdBy_uid: account.uid,
        programme_id,
        type,
        fileName: 'example.csv',
        ...(type === UploadType.School && school_id && { school_id })
      },
      data.wizard
    )

    function getStartPath(account, type, upload) {
      if (account.isSchoolUser) {
        return 'format'
      }

      if (!type) {
        return 'type'
      }

      // School uploads need a school chosen before the file
      if (type === UploadType.School && !upload.school_id) {
        return 'school'
      }

      return 'file'
    }

    data.startPath = getStartPath(account, type, upload)

    return saveAndRedirect(
      request,
      response,
      `${upload.uri}/new/${data.startPath}`
    )
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  request(request, response) {
    const { programme_id } = request.params
    const { school_id } = request.query
    const { data } = request.session
    const { account } = response.locals

    const upload = Upload.create(
      {
        createdAt: today(),
        createdBy_uid: account.uid,
        requestedAt: today(),
        requestedBy_uid: account.uid,
        programme_id,
        type: UploadType.School,
        school_id
      },
      data.wizard
    )

    return saveAndRedirect(
      request,
      response,
      `${upload.uri}/request/year-groups`
    )
  },

  /**
   * @param {string} type - Form type
   * @returns {RequestHandler<Record<string, string>>} Request handler
   */
  update(type) {
    return (request, response) => {
      const { upload_id } = request.params
      const { data } = request.session
      const { __, account } = response.locals

      // Update session data
      let upload = Upload.update(
        upload_id,
        data.wizard.uploads[upload_id],
        data.wizard
      )

      if (type === 'new' || type === 'edit') {
        // Record file upload (restarts processing)
        upload.uploadedAt = today()
        upload.uploadedBy_uid = account.uid

        const uploadOutcome = getUploadOutcome(upload, type === 'edit')
        processUpload(upload, uploadOutcome, data)
      } else if (type === 'request') {
        // Add assignees before updating upload
        upload.assignee_emails = request.body.upload.assignee_emails
      }

      upload = Upload.create(upload, data)

      // Clean up session data
      delete data.upload
      delete data.wizard

      if (
        [UploadStatus.Requested, UploadStatus.Processing].includes(
          upload.status
        )
      ) {
        const successMessage = account.isSchoolUser
          ? 'successSchoolUser'
          : 'success'

        request.flash('success', __(`upload.${type}.${successMessage}`))
      }

      let nextPage = '/uploads'
      if ([UploadStatus.Failed, UploadStatus.Invalid].includes(upload.status)) {
        nextPage = upload.uri
      } else if (type === 'request') {
        nextPage = `${upload.school.uri}/uploads`
      }

      saveAndRedirect(request, response, nextPage)
    }
  },

  /**
   * @param {string} type - Form type
   * @returns {RequestHandler<Record<string, string>>} Request handler
   */
  readForm(type) {
    return (request, response, next) => {
      const { upload_id } = request.params
      const { data } = request.session
      const { __, account } = response.locals

      // Setup wizard if not already setup
      let upload = Upload.findOne(upload_id, data.wizard)
      if (!upload) {
        upload = Upload.create(response.locals.upload, data.wizard)
      }

      // Journey for SAIS teams to request an upload from a school
      const saisRequestJourney = {
        [`/${upload_id}/request/year-groups`]: {},
        [`/${upload_id}/request/assignees`]: {},
        [`/${upload_id}`]: {}
      }

      // Journey for SAIS teams
      const saisJourney = {
        [`/`]: {},
        ...(data.startPath === 'type'
          ? {
              [`/${upload_id}/${type}/type`]: {
                [`/${upload_id}/${type}/file`]: {
                  data: 'upload.type',
                  excludedValue: UploadType.School
                }
              },
              [`/${upload_id}/${type}/school`]: {},
              [`/${upload_id}/${type}/year-groups`]: {},
              [`/${upload_id}/${type}/file`]: {}
            }
          : {
              [`/${upload_id}/${type}/school`]: {},
              [`/${upload_id}/${type}/year-groups`]: {},
              [`/${upload_id}/${type}/file`]: {}
            }),
        [`/${upload_id}`]: {}
      }

      // Journey for school teams
      const schoolJourney = {
        [`/`]: {},
        [`/${upload_id}/${type}/format`]: {},
        [`/${upload_id}/${type}/year-groups`]: {},
        [`/${upload_id}/${type}/file`]: {},
        [`/${upload_id}`]: {}
      }

      let journey
      if (type === 'request') {
        journey = saisRequestJourney
      } else {
        journey = account.isSchoolUser ? schoolJourney : saisJourney
      }

      upload = new Upload(upload, data)
      response.locals.upload = upload

      response.locals.paths = wizard(journey, request)

      response.locals.type = type

      response.locals.formatItems = [
        {
          text: UploadFormat.Arbor
        },
        {
          text: UploadFormat.Bromcom
        },
        {
          text: UploadFormat.SIMS
        },
        {
          divider: 'or'
        },
        {
          text: __(`upload.format.${UploadFormat.Mavis}.label`),
          value: UploadFormat.Mavis
        }
      ]

      response.locals.typeItems = Object.entries(UploadType).map(
        ([key, value]) => ({
          text: UploadType[key],
          hint: __(`upload.type.hint.${key}`),
          value
        })
      )

      if (upload.school) {
        response.locals.assigneeItems = upload.school.users.map((user) => ({
          text: user.email,
          hint: user.firstNameAndLastName,
          value: user.email
        }))

        response.locals.yearGroupItems = upload.school.yearGroups.map(
          (yearGroup) => ({
            text: formatYearGroup(yearGroup),
            value: yearGroup
          })
        )
      }

      next()
    }
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  showForm(request, response) {
    const { view } = request.params

    return response.render(`upload/form/${view}`)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  updateForm(request, response) {
    const { upload_id } = request.params
    const { data } = request.session
    const { paths } = response.locals

    Upload.update(upload_id, request.body.upload, data.wizard)

    return saveAndRedirect(request, response, paths.next)
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  delete(request, response) {
    const { upload_id } = request.params
    const { data } = request.session
    const { __ } = response.locals

    // Delete any school moves reported by the upload
    deleteUploadMoves(upload_id, data)

    Upload.delete(upload_id, data)

    request.flash('success', __(`upload.delete.success`))

    return saveAndRedirect(request, response, '/uploads')
  },

  /**
   * @param {'submit'|'approve'|'reject'|'decision'|'delete'} type - Review type
   * @returns {RequestHandler<Record<string, string>>} Request handler
   */
  review(type) {
    return (request, response) => {
      const { upload_id } = request.params
      const { data } = request.session
      const { __, account, upload } = response.locals

      if (type === 'decision') {
        type = request.body.decision
      }

      // Uploads with an error that stops review can’t be approved
      if (type === 'approve' && !account.can('approve', upload)) {
        return response.redirect(upload.uri)
      }

      if (type === 'delete') {
        // Delete any school moves reported by the upload
        deleteUploadMoves(upload_id, data)

        Upload.delete(upload_id, data)

        request.flash('success', __(`upload.delete.success`))
      }

      Upload.update(
        upload_id,
        {
          updatedBy_uid: account.uid,
          ...(type === 'submit' && {
            submittedAt: today(),
            submittedBy_uid: account.uid
          }),
          ...(type === 'approve' && {
            approvedAt: today(),
            approvedBy_uid: account.uid
          }),
          ...(type === 'reject' && {
            rejectedAt: today(),
            rejectedBy_uid: account.uid,
            rejectionReason: request.body.upload?.rejectionReason
          })
        },
        data
      )

      request.flash('success', __(`upload.${type}.success`))

      delete data.decision

      return saveAndRedirect(request, response, '/uploads')
    }
  },

  /**
   * @type {RequestHandler<Record<string, string>>}
   */
  removeRelationships(request, response) {
    const { __, upload } = response.locals

    request.flash('success', __('upload.removeRelationships.success'))

    return saveAndRedirect(request, response, upload.uri)
  }
}

/**
 * @import { RequestHandler, RequestParamHandler } from 'express'
 */
