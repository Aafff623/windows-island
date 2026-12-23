namespace BrimDeck.Core;

// H4: Display-only timezone conversion. Scheduling, reminders, calendar, and weather stay on local time.
public static class ClockTimeZone
{
    public static TimeZoneInfo Resolve(string? timeZoneId)
    {
        if (string.IsNullOrWhiteSpace(timeZoneId)) return TimeZoneInfo.Local;
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById(timeZoneId.Trim());
        }
        catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException)
        {
            return TimeZoneInfo.Local;
        }
    }

    public static DateTimeOffset NowIn(DateTimeOffset utcNow, string? timeZoneId)
    {
        var tz = Resolve(timeZoneId);
        return TimeZoneInfo.ConvertTime(utcNow, tz);
    }

    public static (string TimeText, string DateText, bool DifferentDay) FormatDisplay(
        DateTimeOffset utcNow,
        string? timeZoneId,
        bool showSeconds = false)
    {
        var local = utcNow.ToLocalTime();
        var shown = NowIn(utcNow, timeZoneId);
        string time = shown.ToString(showSeconds ? "HH:mm:ss" : "HH:mm");
        string date = shown.ToString("MM/dd");
        bool diff = DateOnly.FromDateTime(shown.DateTime) != DateOnly.FromDateTime(local.DateTime);
        return (time, date, diff);
    }
}
