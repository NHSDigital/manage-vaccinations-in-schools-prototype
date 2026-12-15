import { fakerEN_GB as faker } from '@faker-js/faker'

import { removeDays, today } from '../utils/date.js'

/**
 * Generate date patient was last searched for in Imms API
 *
 * Patients in upcoming sessions are searched for daily, everyone else at least
 * every 28 days. Searches run at 6am.
 *
 * @param {Patient} patient - Patient record
 * @returns {Date|undefined} Date last searched for
 */
export function generateLastSearchedAt(patient) {
  // 5% of patients have never been searched for
  const hasBeenSearched = faker.datatype.boolean(0.95)
  if (!hasBeenSearched) {
    return
  }

  const isInUpcomingSession = patient.patientSessions.some(
    ({ session }) => session?.isPlanned || session?.isActive
  )

  const lastSearchedAt = isInUpcomingSession
    ? today()
    : removeDays(today(), faker.number.int({ min: 1, max: 28 }))
  lastSearchedAt.setHours(6, 0, 0, 0)

  return lastSearchedAt
}

/**
 * @import { Patient } from '../models.js'
 */
