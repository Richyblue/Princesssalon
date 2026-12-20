
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const sequelize = require("../config/db");

const User = require("../models/User");
const QRCode = require("qrcode");
const Staff = require("../models/Staff");

// Generate unique Staff QR token
const generateStaffQRCode = () => {
  return `PS-${crypto.randomBytes(12).toString("hex").toUpperCase()}`;
};

// Extract uploaded files
const getStaffMedia = (files = {}) => {
  const photo = files.photo?.[0];
  const signature = files.signature?.[0];

  return {
    ...(photo && {
      photo: photo.buffer,
      photoMimeType: photo.mimetype,
    }),

    ...(signature && {
      signature: signature.buffer,
      signatureMimeType: signature.mimetype,
    }),
  };
};

// Remove binary fields before returning staff records
const cleanStaffResponse = (staff) => {
  const data = staff.toJSON();

  delete data.photo;
  delete data.photoMimeType;
  delete data.signature;
  delete data.signatureMimeType;

  return data;
};


exports.createStaff = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const {
      fullname,
      email,
      phone,
      password,
      role,
      position,
      salary,
      employmentType,
      hmoProvider,
      hmoNumber,
      commissionRate,
      commissionCycle,
    } = req.body;

    // Validate required fields
    if (!fullname || !email || !password || !role) {
      await transaction.rollback();

      return res.status(400).json({
        success: false,
        message: "Fullname, email, password and role are required",
      });
    }

    // Check existing user
    const existingUser = await User.findOne({
      where: { email },
      transaction,
    });

    console.log("Existing User:", existingUser);

    if (existingUser) {
      await transaction.rollback();

      return res.status(400).json({
        success: false,
        message: "Email already exists",
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create User
    const user = await User.create(
      {
        fullname,
        email,
        phone,
        password: hashedPassword,
        role,
      },
      { transaction }
    );

    // Generate unique QR code
    const qrCode = generateStaffQRCode();

    // Create Staff
    const staff = await Staff.create(
      {
        UserId: user.id,

        position,

        salary:
          employmentType === "salary"
            ? Number(salary)
            : employmentType === "salary_and_commission"
              ? Number(salary)
              : null,

        employmentType,

        hmoProvider: hmoProvider?.trim() || null,
        hmoNumber: hmoNumber?.trim() || null,

        // Fixed 30% commission
        commissionRate:
          employmentType === "commission" ||
          employmentType === "salary_and_commission"
            ? 30
            : 0,

        // Fixed commission cycle
        commissionCycle:
          employmentType === "commission" ||
          employmentType === "salary_and_commission"
            ? "weekly"
            : null,

        // Staff QR code
        qrCode,

        // Optional photograph and signature
        ...getStaffMedia(req.files),
      },
      { transaction }
    );

    await transaction.commit();

    return res.status(201).json({
      success: true,
      message: "Staff created successfully",

      user: {
        id: user.id,
        fullname: user.fullname,
        email: user.email,
        role: user.role,
      },

      staff: cleanStaffResponse(staff),

      qrCode,
    });

  } catch (error) {
    if (!transaction.finished) {
      await transaction.rollback();
    }

    console.error("CREATE STAFF ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


exports.getStaff = async (req, res) => {
  try {
    const staffs = await Staff.findAll({
      attributes: {
        exclude: [
          "photo",
          "photoMimeType",
          "signature",
          "signatureMimeType",
        ],
      },

      include: [
        {
          model: User,
          attributes: [
            "id",
            "fullname",
            "email",
            "phone",
            "role",
            "isActive",
          ],
        },
      ],
    });

    return res.status(200).json({
      success: true,
      staffs,
    });

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


exports.getSingleStaff = async (req, res) => {
  try {
    const staff = await Staff.findByPk(req.params.id, {
      attributes: {
        exclude: [
          "photo",
          "photoMimeType",
          "signature",
          "signatureMimeType",
        ],
      },

      include: [
        {
          model: User,
          attributes: [
            "id",
            "fullname",
            "email",
            "phone",
            "role",
          ],
        },
      ],
    });

    if (!staff) {
      return res.status(404).json({
        success: false,
        message: "Staff not found",
      });
    }

    return res.json({
      success: true,
      staff,
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


exports.updateStaff = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const { id } = req.params;

    const {
      fullname,
      email,
      phone,
      role,
      password,
      position,
      salary,
      employmentType,
      commissionRate,
      commissionCycle,
      hmoProvider,
      hmoNumber,
    } = req.body;

    const staff = await Staff.findByPk(id, {
      include: [User],
      transaction,
    });

    if (!staff) {
      await transaction.rollback();

      return res.status(404).json({
        success: false,
        message: "Staff not found",
      });
    }

    const user = staff.User;

    // Prevent duplicate emails
    if (email) {
      const existingUser = await User.findOne({
        where: { email },
        transaction,
      });

      if (existingUser && existingUser.id !== user.id) {
        await transaction.rollback();

        return res.status(400).json({
          success: false,
          message: "Email already exists",
        });
      }
    }

    user.fullname = fullname;
    user.email = email;
    user.phone = phone;
    user.role = role;

    if (password && password.trim() !== "") {
      user.password = await bcrypt.hash(password, 10);
    }

    await user.save({ transaction });

    staff.position = position;
    staff.salary = salary;
    staff.employmentType = employmentType;
    staff.commissionRate = commissionRate;
    staff.commissionCycle = commissionCycle;
    staff.hmoProvider = hmoProvider;
    staff.hmoNumber = hmoNumber;

    // Replace photograph/signature only when a new file is uploaded.
    // If no new file is provided, the existing image remains unchanged.
    const media = getStaffMedia(req.files);

    if (media.photo) {
      staff.photo = media.photo;
      staff.photoMimeType = media.photoMimeType;
    }

    if (media.signature) {
      staff.signature = media.signature;
      staff.signatureMimeType = media.signatureMimeType;
    }

    await staff.save({ transaction });

    await transaction.commit();

    return res.json({
      success: true,
      message: "Staff updated successfully",
    });

  } catch (error) {
    if (!transaction.finished) {
      await transaction.rollback();
    }

    console.error("UPDATE STAFF ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


exports.updateStaffStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    const staff = await Staff.findByPk(id, {
      include: [User],
    });

    if (!staff) {
      return res.status(404).json({
        success: false,
        message: "Staff not found",
      });
    }

    staff.User.isActive = isActive;

    await staff.User.save();

    return res.status(200).json({
      success: true,
      message: isActive
        ? "Staff activated successfully."
        : "Staff deactivated successfully.",
      staff,
    });

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// Retrieve staff photograph and signature
exports.getStaffMedia = async (req, res) => {
  try {
    const staff = await Staff.findByPk(req.params.id, {
      attributes: [
        "id",
        "photo",
        "photoMimeType",
        "signature",
        "signatureMimeType",
      ],
    });

    if (!staff) {
      return res.status(404).json({
        success: false,
        message: "Staff not found",
      });
    }

    const photo = staff.photo
      ? `data:${staff.photoMimeType};base64,${Buffer.from(staff.photo).toString("base64")}`
      : null;

    const signature = staff.signature
      ? `data:${staff.signatureMimeType};base64,${Buffer.from(staff.signature).toString("base64")}`
      : null;

    return res.status(200).json({
      success: true,
      staffId: staff.id,
      photo,
      signature,
    });

  } catch (error) {
    console.error("GET STAFF MEDIA ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// Remove staff photograph
exports.deleteStaffPhoto = async (req, res) => {
  try {
    const staff = await Staff.findByPk(req.params.id);

    if (!staff) {
      return res.status(404).json({
        success: false,
        message: "Staff not found",
      });
    }

    staff.photo = null;
    staff.photoMimeType = null;

    await staff.save();

    return res.json({
      success: true,
      message: "Staff photograph removed successfully",
    });

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// Remove staff signature
exports.deleteStaffSignature = async (req, res) => {
  try {
    const staff = await Staff.findByPk(req.params.id);

    if (!staff) {
      return res.status(404).json({
        success: false,
        message: "Staff not found",
      });
    }

    staff.signature = null;
    staff.signatureMimeType = null;

    await staff.save();

    return res.json({
      success: true,
      message: "Staff signature removed successfully",
    });

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};



exports.getStaffQRCode = async (req, res) => {
  try {
    const { id } = req.params;

    const staff = await Staff.findByPk(id);

    if (!staff) {
      return res.status(404).json({
        success: false,
        message: "Staff not found",
      });
    }

    // Automatically generate QR code for existing staff
    // whose QR code is missing.
    if (!staff.qrCode || !staff.qrCode.trim()) {
      let newQRCode;
      let existingQRCode;

      // Ensure the generated token is unique.
      do {
        newQRCode = generateStaffQRCode();

        existingQRCode = await Staff.findOne({
          where: { qrCode: newQRCode },
          attributes: ["id"],
        });
      } while (existingQRCode);

      // Permanently save the QR code to this staff record.
      staff.qrCode = newQRCode;
      await staff.save();
    }

    // Generate QR image from the saved staff token.
    const qrImage = await QRCode.toDataURL(staff.qrCode, {
      width: 500,
      margin: 2,
      errorCorrectionLevel: "H",
      color: {
        dark: "#000000",
        light: "#FFFFFF",
      },
    });

    return res.status(200).json({
      success: true,
      message: "Staff QR code retrieved successfully",
      staffId: staff.id,
      qrCode: staff.qrCode,
      qrImage,
    });

  } catch (error) {
    console.error("GENERATE STAFF QR ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to generate staff QR code",
      error: error.message,
    });
  }
};
