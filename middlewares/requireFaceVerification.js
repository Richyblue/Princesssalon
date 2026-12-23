const faceBiometricService = require("../service/faceBiometricService");
const CompanySettings = require("../models/CompanySettings");

/*
 * Enforces the owner-controlled facial verification setting on the server.
 * Verification remains enabled by default for existing installations.
 */
module.exports = async (req, res, next) => {
    try {
        const settings = await CompanySettings.findOne({
            attributes: ["faceVerificationEnabled"],
        });

        // Fail closed if settings cannot be read or are not yet configured.
        const faceVerificationEnabled = settings
            ? settings.faceVerificationEnabled !== false
            : true;

        if (!faceVerificationEnabled) {
            return next();
        }

        await faceBiometricService.consumeToken({
            token: req.body?.verificationToken,
            qrCode: req.body?.qrCode,
        });
        return next();
    } catch (error) {
        return res.status(403).json({
            success: false,
            message: error.message || "Face verification is required.",
        });
    }
};
