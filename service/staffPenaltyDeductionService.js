const StaffPenalty = require('../models/StaffPenalty')

/** Apply approved commission-source penalties against a gross commission payout. */
const applyApprovedPenalties = async (StaffId, grossPayoutAmount) => {
  const staffId = Number(StaffId || 0)
  let remainingPayout = Math.max(Number(grossPayoutAmount || 0), 0)
  let totalDeducted = 0
  const items = []
  if (!staffId || remainingPayout <= 0) return { totalDeducted: 0, items: [] }

  const penalties = await StaffPenalty.findAll({
    where: { StaffId: staffId, deductionSource: 'commission', status: 'approved' },
    order: [['penaltyDate', 'ASC'], ['id', 'ASC']],
  })

  for (const penalty of penalties) {
    if (remainingPayout <= 0) break
    const penaltyTotal = Math.max(Number(penalty.penaltyAmount || 0), 0)
    const alreadyDeducted = Math.max(Number(penalty.deductedAmount || 0), 0)
    const balance = Math.max(penaltyTotal - alreadyDeducted, 0)
    if (balance <= 0) {
      await penalty.update({ status: 'deducted' })
      continue
    }
    const deduction = Math.min(balance, remainingPayout)
    const newDeductedAmount = Number((alreadyDeducted + deduction).toFixed(2))
    const fullySettled = newDeductedAmount >= penaltyTotal - 0.005
    await penalty.update({
      deductedAmount: newDeductedAmount,
      status: fullySettled ? 'deducted' : 'approved',
    })
    totalDeducted += deduction
    remainingPayout -= deduction
    items.push({
      penaltyId: penalty.id,
      penaltyType: penalty.penaltyType,
      reason: penalty.reason || null,
      deductedAmount: Number(deduction.toFixed(2)),
      remainingPenaltyBalance: Number(Math.max(penaltyTotal - newDeductedAmount, 0).toFixed(2)),
      status: fullySettled ? 'deducted' : 'approved',
    })
  }
  return { totalDeducted: Number(totalDeducted.toFixed(2)), items }
}
module.exports = { applyApprovedPenalties }
