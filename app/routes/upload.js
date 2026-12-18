import express from 'express'

import { uploadController as upload } from '../controllers/upload.js'

const router = express.Router({ strict: true, mergeParams: true })

router.get('/', upload.readAll, upload.list)
router.post('/', upload.filterList)

router.get('/guides{/:view}', upload.showGuide)

router.get('/new', upload.new)
router.get('/request', upload.request)

router.param('upload_id', upload.read)

router.all('/:upload_id/request/:view', upload.readForm('request'))
router.get('/:upload_id/request/:view', upload.showForm)
router.post('/:upload_id/request/assignees', upload.update('request'))
router.post('/:upload_id/request/:view', upload.updateForm)

router.all('/:upload_id/new/:view', upload.readForm('new'))
router.get('/:upload_id/new/:view', upload.showForm)
router.post('/:upload_id/new/file', upload.update('new'))
router.post('/:upload_id/new/:view', upload.updateForm)

router.all('/:upload_id/edit/:view', upload.readForm('edit'))
router.get('/:upload_id/edit/:view', upload.showForm)
router.post('/:upload_id/edit/file', upload.update('edit'))
router.post('/:upload_id/edit/:view', upload.updateForm)

router.get(
  '/:upload_id/remove-relationships',
  upload.action('bulk remove relationships')
)
router.post('/:upload_id/remove-relationships', upload.removeRelationships)

router.get('/:upload_id/continue', upload.showContinue)
router.get('/:upload_id/records', upload.listRecords)
router.post('/:upload_id/records/:patient_uuid', upload.resolveRecord)
router.post('/:upload_id/moves{/:move_uuid}', upload.resolveMoves)

router.post('/:upload_id/submit', upload.review('submit'))
router.post('/:upload_id/approve', upload.review('approve'))
router.post('/:upload_id/delete', upload.review('delete'))
router.post('/:upload_id', upload.review('decision'))

router.get('/:upload_id{/:view}', upload.show)

export const uploadRoutes = router
