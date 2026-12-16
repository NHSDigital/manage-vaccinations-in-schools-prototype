import express from 'express'

import { downloadController as download } from '../controllers/download.js'
import { moveController as move } from '../controllers/move.js'

const router = express.Router({ strict: true, mergeParams: true })

router.get('/', move.readAll, move.list)

router.all('/download', download.readForm('moves'))
router.get('/download', download.showForm)
router.post('/download', download.download)

router.param('move_uuid', move.read)

router.get('/:move_uuid', move.show)
router.post('/:move_uuid', move.update)

export const moveRoutes = router
