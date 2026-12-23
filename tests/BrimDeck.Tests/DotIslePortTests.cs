using BrimDeck.Core;
using BrimDeck.Core.Notices;

internal static class DotIslePortTests
{
    public static void Run(Action<string, bool> check)
    {
        // DynamicColor: extracts vibrant blue from solid blue BGRA buffer and meets WCAG 4.5:1
        var blue = new byte[4 * 4 * 4];
        for (int i = 0; i < 16; i++) { blue[i * 4] = 220; blue[i * 4 + 1] = 110; blue[i * 4 + 2] = 30; blue[i * 4 + 3] = 255; }
        string darkAccent = DynamicColor.ExtractAccent(blue, 4, 4, darkBackground: true);
        string lightAccent = DynamicColor.ExtractAccent(blue, 4, 4, darkBackground: false);
        check("DynamicColor: dark extracted accent meets 4.5:1 contrast", DynamicColor.ContrastRatio(darkAccent, "#1C1C1E") >= 4.5);
        check("DynamicColor: light extracted accent meets 4.5:1 contrast", DynamicColor.ContrastRatio(lightAccent, "#FFFFFF") >= 4.5);
        check("DynamicColor: empty buffer falls back to warm orange", DynamicColor.ExtractAccent([], 0, 0, true) == DynamicColor.DefaultDarkAccent);

        // ScreenTimeLedger: active tick accumulation, idle reset, rollover and break reminder
        var ledger = new ScreenTimeLedger();
        var day1 = new DateTimeOffset(2026, 12, 22, 10, 0, 0, TimeSpan.FromHours(8));
        check("ScreenTime: no alert before threshold", !ledger.RecordTick(day1, 30_000, true, true, 15));
        check("ScreenTime: accumulates today ms", ledger.TodayMs(day1) == 30_000);
        check("ScreenTime: idle resets continuous counter", !ledger.RecordTick(day1.AddMinutes(1), 30_000, false, true, 15) && ledger.ContinuousActiveMs == 0);
        for (int i = 0; i < 3; i++) ledger.RecordTick(day1.AddMinutes(2 + i), 300_000, true, true, 15);
        check("ScreenTime: break reminder triggers after continuous limit", ledger.LastBreakAlertAt is not null && ledger.ContinuousActiveMs == 0);
        var day2 = day1.AddDays(1);
        ledger.RecordTick(day2, 60_000, true, false, 60);
        check("ScreenTime: day rollover keeps yesterday total", ledger.YesterdayMs(day2) == 930_000 && ledger.TodayMs(day2) == 60_000);
        var roundTrip = ScreenTimeLedger.LoadJson(ledger.ToJson());
        check("ScreenTime: JSON round-trip preserves today and yesterday", roundTrip.TodayMs(day2) == 60_000 && roundTrip.YesterdayMs(day2) == 930_000);

        // WttrIpParser: parses valid nearest_area and rejects control chars
        string validWttr = "{\"nearest_area\":[{\"areaName\":[{\"value\":\"Hangzhou\"}],\"region\":[{\"value\":\"Zhejiang\"}],\"country\":[{\"value\":\"China\"}],\"latitude\":\"30.25\",\"longitude\":\"120.16\"}]}";
        var parsedCity = WttrIpParser.Parse(validWttr);
        check("WttrIpParser: parses city name and coordinates", parsedCity is not null && parsedCity.Name.Contains("Hangzhou") && Math.Abs(parsedCity.Latitude - 30.25) < 0.01);
        check("WttrIpParser: rejects invalid JSON", WttrIpParser.Parse("{broken") is null);
        check("WttrIpParser: rejects control chars in city name", WttrIpParser.Parse("{\"nearest_area\":[{\"areaName\":[{\"value\":\"Bad\\u0007City\"}]}]}") is null);

        // WeatherRainPolicy: respects lead time, probability threshold and cooldown
        var now = new DateTimeOffset(2026, 12, 22, 12, 0, 0, TimeSpan.FromHours(8));
        var rainSoon = new RainOutlook([0, 0, 0.5], StartsIn: 40, StopsIn: 60, Snow: false);
        check("WeatherRainPolicy: alerts within lead time and threshold", WeatherRainPolicy.ShouldAlert(true, rainSoon, 75, now, null, 60, 60, 60));
        check("WeatherRainPolicy: skips when starts beyond lead time", !WeatherRainPolicy.ShouldAlert(true, rainSoon, 75, now, null, 30, 60, 60));
        check("WeatherRainPolicy: skips below probability threshold", !WeatherRainPolicy.ShouldAlert(true, rainSoon, 40, now, null, 60, 60, 60));
        check("WeatherRainPolicy: skips during cooldown", !WeatherRainPolicy.ShouldAlert(true, rainSoon, 75, now, now.AddMinutes(-20), 60, 60, 60));
        check("WeatherRainPolicy: alerts after cooldown expires", WeatherRainPolicy.ShouldAlert(true, rainSoon, 75, now, now.AddMinutes(-61), 60, 60, 60));

        // NoticeSounds: all 12 DotIsle MIT WAV cues are registered
        var diCues = NoticeSounds.BuiltIn.Where(s => s.Id.StartsWith("di_", StringComparison.Ordinal)).ToList();
        check("NoticeSounds: registers 12 DotIsle MIT WAV cues", diCues.Count == 12 && diCues.All(s => !string.IsNullOrEmpty(s.AssetFile) && s.AssetFile.EndsWith(".wav")));
    }
}
