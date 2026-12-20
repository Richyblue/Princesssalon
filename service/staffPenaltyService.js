const { Op } = require('sequelize')
const StaffPenalty = require('../models/StaffPenalty')
const Staff = require('../models/Staff')
const Commission = require('../models/Commission')
const CompanySettings = require('../models/CompanySettings')

const PENALTY_CONFIG = {
  late: { enabled: 'latePenaltyEnabled', rate: 'latePenaltyPercent' },
  absent: { enabled: 'absentPenaltyEnabled' },
  movement_overstay: { enabled: 'movementOverstayPenaltyEnabled', rate: 'overStayPenaltyPercent' },
  overtime: { enabled: 'overtimePenaltyEnabled' },
  // CompanySettings supplied does not define earlyClockoutPenaltyEnabled.
  // Global allowPenalty remains the switch for this penalty type.
  early_clockout: {},
}

const toValidDate = (value) => {
  const date = value ? new Date(value) : new Date()
  if (Number.isNaN(date.getTime())) throw new Error('Invalid penalty date')
  return date
}

// Calendar-cycle boundaries are calculated in the server's local timezone.
// Set the Node/VPS timezone to Africa/Lagos so these match the business day.
const getCommissionCycleRange = (date, cycle) => {
  const start = new Date(date)
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)

  if (cycle === 'daily') {
    end.setDate(end.getDate() + 1)
  } else if (cycle === 'weekly') {
    const day = start.getDay() // Sunday=0
    const daysSinceMonday = (day + 6) % 7
    start.setDate(start.getDate() - daysSinceMonday)
    end.setTime(start.getTime())
    end.setDate(end.getDate() + 7)
  } else {
    start.setDate(1)
    end.setTime(start.getTime())
    end.setMonth(end.getMonth() + 1)
  }
  end.setMilliseconds(end.getMilliseconds() - 1)
  return { start, end }
}

const getCommissionCycleBase = async (StaffId, penaltyDate, staff) => {
  const { start, end } = getCommissionCycleRange(penaltyDate, staff.commissionCycle || 'monthly')
  const rows = await Commission.findAll({
    where: {
      StaffId,
      commissionDate: {
        [Op.between]: [
          `${start.getFullYear()}-${String(start.getMonth()+1).padStart(2,'0')}-${String(start.getDate()).padStart(2,'0')}`,
          `${end.getFullYear()}-${String(end.getMonth()+1).padStart(2,'0')}-${String(end.getDate()).padStart(2,'0')}`,
        ],
      },
    },
    attributes: ['commissionAmount'],
  })
  return rows.reduce((sum, row) => sum + Math.max(Number(row.commissionAmount || 0), 0), 0)
}

const createAutomaticPenalty = async ({
  StaffId,
  AttendanceId = null,
  StaffMovementId = null,
  penaltyType,
  reason,
  penaltyDate: suppliedPenaltyDate = new Date(),
}) => {
  const staff = await Staff.findByPk(StaffId)
  if (!staff) throw new Error('Staff not found')

  const settings = await CompanySettings.findOne()
  if (!settings) throw new Error('Company settings have not been configured')
  if (settings.allowPenalty === false) return null

  const config = PENALTY_CONFIG[penaltyType]
  if (!config) throw new Error(`Unsupported penalty type: ${penaltyType}`)
  if (config.enabled && settings[config.enabled] === false) return null

  const penaltyDate = toValidDate(suppliedPenaltyDate)
  const duplicateWhere = { StaffId, penaltyType }
  if (AttendanceId) duplicateWhere.AttendanceId = AttendanceId
  if (StaffMovementId) duplicateWhere.StaffMovementId = StaffMovementId
  const existingPenalty = await StaffPenalty.findOne({ where: duplicateWhere })
  if (existingPenalty) return existingPenalty

  const employmentType = String(staff.employmentType || '')
  .trim()
  .toLowerCase()

const basis = String(settings.penaltyBasis || 'commission')
  .trim()
  .toLowerCase()

let deductionSource
let baseAmount = 0

// Fixed amount penalties follow the staff member's employment type.
if (basis === 'fixed_amount') {
  if (employmentType === 'salary') {
    deductionSource = 'salary'
  } else if (employmentType === 'commission') {
    deductionSource = 'commission'
  } else {
    throw new Error(`Unsupported staff employment type: ${staff.employmentType}`)
  }
} else {
  // Percentage penalties use each staff member's own earnings type.
  if (employmentType === 'salary') {
    deductionSource = 'salary'
    baseAmount = Math.max(Number(staff.salary || 0), 0)
  } else if (employmentType === 'commission') {
    deductionSource = 'commission'
    baseAmount = await getCommissionCycleBase(
      StaffId,
      penaltyDate,
      staff
    )
  } else {
    throw new Error(`Unsupported staff employment type: ${staff.employmentType}`)
  }
}

  const configuredFixedAmount = Number(settings.defaultPenaltyAmount || 0)
  const configuredRate = Number(
    (config.rate && settings[config.rate] != null ? settings[config.rate] : settings.penaltyRate) || 0
  )

  let penaltyAmount
  let penaltyRate = configuredRate
  if (basis === 'fixed_amount') {
    penaltyAmount = configuredFixedAmount
    penaltyRate = 0
  } else {
    penaltyAmount = baseAmount > 0 ? (baseAmount * configuredRate) / 100 : 0
  }

  if (!Number.isFinite(penaltyAmount) || penaltyAmount <= 0) return null

  return StaffPenalty.create({
    StaffId,
    AttendanceId,
    StaffMovementId,
    penaltyType,
    penaltyRate,
    baseAmount: Number(baseAmount.toFixed(2)),
    penaltyAmount: Number(penaltyAmount.toFixed(2)),
    deductedAmount: 0,
    deductionSource,
    reason,
    penaltyDate,
    status: 'pending',
  })
}

module.exports = { createAutomaticPenalty, getCommissionCycleRange, getCommissionCycleBase }
