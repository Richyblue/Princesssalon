const User = require("./User");
const Staff = require("./Staff");
const StaffPenalty = require("./StaffPenalty");
const Attendance = require("./Attendance");
const StaffMovement = require("./StaffMovement");
const Service = require('./Service');
const ServiceCommission = require('./ServiceCommission')
const Commission = require("./Commission")

const models = {
  User,
  Staff,
  StaffPenalty,
  Attendance,
  StaffMovement,
  Service,
  ServiceCommission,
  Commission,
};

Object.values(models).forEach((model) => {
  if (typeof model.associate === "function") {
    model.associate(models);
  }
});

module.exports = models;