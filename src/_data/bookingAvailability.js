const workshops = require("./workshops.js");
const site = require("./site.js")();

// Latest time a session may START. Slots beginning after this are never
// offered in the calendar and are rejected by the Worker.
const DEFAULT_MAX_START_TIME = "19:00";

const SIGNS_CALL_RULES = [
  ...["10:00-11:00", "11:00-12:00", "12:00-13:00", "13:00-14:00", "14:00-15:00", "15:00-16:00", "16:00-17:00", "17:00-18:00", "18:00-19:00", "19:00-20:00"].map((time) => ({ weekday: 0, time })),
  ...["10:00-11:00", "11:00-12:00", "12:00-13:00", "13:00-14:00", "14:00-15:00", "15:00-16:00", "16:00-17:00", "17:00-18:00", "18:00-19:00", "19:00-20:00"].map((time) => ({ weekday: 1, time })),
  ...["17:00-18:00", "18:00-19:00", "19:00-20:00"].map((time) => ({ weekday: 2, time })),
];

module.exports = () => {
  const manifest = {
    maxStartTime: site.bookingMaxStartTime || DEFAULT_MAX_START_TIME,
    workshops: {
      "signs-call": {
        windowWeeks: 6,
        rules: SIGNS_CALL_RULES,
      },
    },
  };

  workshops()
    .filter((w) => w.recurringAvailability && w.recurringAvailability.length)
    .forEach((w) => {
      manifest.workshops[w.slug] = {
        windowWeeks: Number(w.bookingWindowWeeks) || 8,
        rules: w.recurringAvailability.map((rule) => ({
          weekday: Number(rule.weekday),
          time: rule.time,
        })),
      };
    });

  return manifest;
};
