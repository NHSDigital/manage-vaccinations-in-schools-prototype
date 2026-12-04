import { InstructionMethod } from '../enums.js'
import { Programme } from '../models.js'
import { formatDate } from '../utils/date.js'
import { formatMarkdown } from '../utils/string.js'

import { BaseModel } from './base.js'

/**
 * @typedef {BaseModelOptions & object} InstructionOptions
 * @property {string} [uuid] - Instruction UUID
 * @property {InstructionStatus} [status] - Status
 * @property {InstructionMethod} [method] - How the PSD was added
 * @property {string} [note] - Triage note, if the PSD was added during triage
 */

/**
 * @class Instruction
 */
export class Instruction extends BaseModel {
  static contextKey = 'instructions'
  static identifierKey = 'uuid'
  static ns = 'instruction'

  /**
   * @param {BaseModelOptions & InstructionOptions} options - Options
   * @param {object} [context] - Context
   */
  constructor(options, context) {
    super(options, context)

    /** @type {string|undefined} */
    this.programme_id

    /** @type {Programme|undefined} */
    this.programme

    this.method = options?.method
    this.note = options?.note

    this.context = context
  }

  /**
   * Was the PSD added during triage?
   *
   * @returns {boolean} True if added during triage, or false otherwise
   */
  get wasAddedDuringTriage() {
    return this.method === InstructionMethod.Triage
  }

  /**
   * Get formatted values
   *
   * @returns {object} Formatted values
   */
  get formatted() {
    return {
      createdAt: formatDate(this.createdAt, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      }),
      createdBy: this.createdBy?.fullName,
      note: this.note && formatMarkdown(this.note)
    }
  }
}

Instruction.relate('programme_id', () => Programme, 'programme')

/**
 * @import { InstructionStatus } from '../enums.js'
 * @import { BaseModelOptions } from './base.js'
 */
