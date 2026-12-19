import dayjs, { Dayjs } from 'dayjs';

/** The hours or minutes of a picker's day that are already over. */
const before = (limit: number) => Array.from({ length: limit }, (_, i) => i);

/** Date picker settings that leave only times still to come. */
export const futureOnly = {
  disabledDate: (d: Dayjs) => !!d && d.isBefore(dayjs(), 'day'),
  disabledTime: (d: Dayjs | null) => {
    const now = dayjs();
    if (!d || !d.isSame(now, 'day')) return {};
    return {
      disabledHours: () => before(now.hour()),
      disabledMinutes: (hour: number) => (hour === now.hour() ? before(now.minute() + 1) : []),
    };
  },
};

/** Form rule for the same thing: a time can pass while the form is open, or be typed in. */
export const notInThePast = {
  validator: (_: unknown, value?: Dayjs) =>
    !value || value.isAfter(dayjs()) ? Promise.resolve() : Promise.reject(new Error('Choose a time that is still to come')),
};
