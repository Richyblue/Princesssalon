const BusinessHours = require("../models/BusinessHours");

const defaultSchedule = [
  { dayOfWeek: "monday", openingTime: "09:00:00", closingTime: "21:00:00", isOpen: true, gracePeriod: 15 },
  { dayOfWeek: "tuesday", openingTime: "09:00:00", closingTime: "21:00:00", isOpen: true, gracePeriod: 15 },
  { dayOfWeek: "wednesday", openingTime: "09:00:00", closingTime: "21:00:00", isOpen: true, gracePeriod: 15 },
  { dayOfWeek: "thursday", openingTime: "09:00:00", closingTime: "21:00:00", isOpen: true, gracePeriod: 15 },
  { dayOfWeek: "friday", openingTime: "09:00:00", closingTime: "22:00:00", isOpen: true, gracePeriod: 15 },
  { dayOfWeek: "saturday", openingTime: "09:00:00", closingTime: "22:00:00", isOpen: true, gracePeriod: 15 },
  { dayOfWeek: "sunday", openingTime: "12:00:00", closingTime: "20:00:00", isOpen: true, gracePeriod: 15 },
];

const ensureDefaultSchedule = async () => {
  const count = await BusinessHours.count();

  if (count === 0) {
    await BusinessHours.bulkCreate(defaultSchedule);
  }
};

// Get weekly schedule
exports.getBusinessHours = async (req, res) => {
  try {
    await ensureDefaultSchedule();

    const hours = await BusinessHours.findAll({
      order: [["id", "ASC"]],
    });

    return res.status(200).json({
      success: true,
      businessHours: hours,
    });
  } catch (error) {
    console.error("GET BUSINESS HOURS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load business hours",
      error: error.message,
    });
  }
};

// Update weekly schedule
exports.updateBusinessHours = async (req, res) => {
  try {
    const { businessHours } = req.body;

    if (!Array.isArray(businessHours)) {
      return res.status(400).json({
        success: false,
        message: "businessHours must be an array",
      });
    }

    const validDays = new Set([
      "monday", "tuesday", "wednesday", "thursday",
      "friday", "saturday", "sunday",
    ]);

    for (const item of businessHours) {
      const dayOfWeek = String(item.dayOfWeek || "").toLowerCase();

      if (!validDays.has(dayOfWeek)) {
        return res.status(400).json({
          success: false,
          message: `Invalid dayOfWeek: ${item.dayOfWeek}`,
        });
      }

      if (typeof item.isOpen !== "boolean") {
        return res.status(400).json({
          success: false,
          message: `isOpen must be true or false for ${dayOfWeek}`,
        });
      }

      if (item.isOpen && (!item.openingTime || !item.closingTime)) {
        return res.status(400).json({
          success: false,
          message: `Opening and closing times are required for ${dayOfWeek}`,
        });
      }

      await BusinessHours.upsert({
        dayOfWeek,
        openingTime: item.openingTime || null,
        closingTime: item.closingTime || null,
        isOpen: item.isOpen,
        gracePeriod: Math.max(0, Number(item.gracePeriod ?? 15)),
      });
    }

    const updatedHours = await BusinessHours.findAll({
      order: [["id", "ASC"]],
    });

    return res.status(200).json({
      success: true,
      message: "Business hours updated successfully",
      businessHours: updatedHours,
    });
  } catch (error) {
    console.error("UPDATE BUSINESS HOURS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update business hours",
      error: error.message,
    });
  }
};

// Get today's business hours using Nigeria/Lagos calendar day.
exports.getTodayBusinessHours = async (req, res) => {
  try {
    await ensureDefaultSchedule();

    const today = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      timeZone: "Africa/Lagos",
    })
      .format(new Date())
      .toLowerCase();

    const businessHours = await BusinessHours.findOne({
      where: { dayOfWeek: today },
    });

    if (!businessHours) {
      return res.status(404).json({
        success: false,
        message: "Business hours not configured for today",
      });
    }

    return res.status(200).json({
      success: true,
      businessHours,
    });
  } catch (error) {
    console.error("GET TODAY BUSINESS HOURS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load today's business hours",
      error: error.message,
    });
  }
};
