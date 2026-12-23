using BrimDeck.Core;

internal static class DaozaiB1Tests
{
    public static void Run(Action<string, bool> check)
    {
        // M4: Default expanded tabs and collapsed readings
        var s = new DeckSettings();
        check("B1 M4 default visible tabs = Usage, Music, Notices",
            s.UsagePage && s.MusicPage && s.NoticesPage &&
            !s.MonitorPage && !s.ClipboardPage && !s.DevicesPage && !s.WeatherPage && !s.AgendaPage);
        check("B1 M4 OpenDelay preserved at 1500ms", s.OpenDelay == 1500);
        check("B1 M4 collapsed monitor readings hidden by default", !s.ShowCollapsedMonitorReadings);
        check("B1 M4 default tab stays Usage", DeckPages.FirstVisible(s) == DeckPage.Usage);

        // M2: Damped spring & speed presets
        var openW = new DampedSpring(0f, IslandMotionSpec.OpenWidthStiffness, IslandMotionSpec.OpenWidthZeta) { Target = 1f };
        float peak = 0f;
        for (int i = 0; i < 120; i++) { openW.Step(1f / 60f); peak = MathF.Max(peak, openW.Position); }
        check("B1 M2 underdamped open spring overshoots then settles", peak > 1.01f && openW.IsSettled());
        var closeS = new DampedSpring(1f, IslandMotionSpec.CloseStiffness, IslandMotionSpec.CloseZeta) { Target = 0f };
        for (int i = 0; i < 60; i++) closeS.Step(1f / 60f);
        check("B1 M2 critically damped close settles cleanly", closeS.Position >= -0.005f && closeS.IsSettled());
        check("B1 M2 speed presets",
            IslandMotionSpec.DelayMsFor(ExpandSpeedPreset.Fast) == 0 &&
            IslandMotionSpec.DelayMsFor(ExpandSpeedPreset.Standard) == 1500 &&
            IslandMotionSpec.DelayMsFor(ExpandSpeedPreset.Gentle) >= 1800);
        check("B1 M2 leave grace = 120ms", IslandMotionSpec.LeaveGrace == TimeSpan.FromMilliseconds(120));

        // H1 + H2: Water tracker, sedentary pause during focus, pomodoro
        var water = new WaterTracker { DailyGoalMl = 1000, CupSizeMl = 250 };
        var now = new DateTimeOffset(2026, 12, 23, 10, 0, 0, TimeSpan.FromHours(8));
        water.Drink(now);
        water.Drink(now.AddMinutes(30));
        check("B1 H1 water tracks intake and progress", water.TotalMlForDay(new DateOnly(2026, 12, 23)) == 500 && Math.Abs(water.ProgressForDay(new DateOnly(2026, 12, 23)) - 0.5) < 1e-6);
        water.UndoLast();
        check("B1 H1 water undo works", water.TotalMlForDay(new DateOnly(2026, 12, 23)) == 250);

        var sed = new SedentaryReminder { ThresholdMinutes = 50 };
        check("B1 H1 sedentary pauses during focus", !sed.Tick(TimeSpan.FromMinutes(55), true, inFocusSession: true) && sed.PendingAfterFocus);
        check("B1 H1 sedentary fires when focus ends", sed.OnFocusEnded());

        var pomo = new PomodoroTimer { FocusMinutes = 25, BreakMinutes = 5 };
        FocusPhase? finished = null;
        pomo.PhaseFinished += p => finished = p;
        pomo.StartFocus();
        pomo.Tick(TimeSpan.FromMinutes(12.5));
        check("B1 H2 pomodoro water level at 50%", Math.Abs(pomo.WaterLevel - 0.5) < 1e-4);
        pomo.Tick(TimeSpan.FromMinutes(13));
        check("B1 H2 pomodoro transitions focus -> break", finished == FocusPhase.Focus && pomo.Phase == FocusPhase.Break && pomo.CompletedSessions == 1);

        // H3: Offline lunar calendar + 24 solar terms (1901-2100)
        var snow = LunarCalendar.ForDate(new DateOnly(2026, 11, 22));
        check("B1 H3 lunar 2026-11-22 = 十月十四 小雪", snow is { Label: "十月十四", SolarTerm: "小雪" });
        var leap = LunarCalendar.ForDate(new DateOnly(2025, 7, 25));
        check("B1 H3 lunar leap month 2025-07-25 = 闰六月初一", leap is { Label: "闰六月初一", IsLeapMonth: true });
        check("B1 H3 lunar bounds 1900/2101 null, 1901/2100 valid",
            LunarCalendar.ForDate(new DateOnly(1900, 12, 31)) is null &&
            LunarCalendar.ForDate(new DateOnly(2101, 1, 1)) is null &&
            LunarCalendar.ForDate(new DateOnly(1901, 1, 1)) is not null &&
            LunarCalendar.ForDate(new DateOnly(2100, 12, 31)) is not null);
        check("B1 H3 resident date modes",
            LunarCalendar.FormatResident(new DateOnly(2026, 11, 22), ResidentDateMode.Both) == "11/22 小雪");

        // H4: Display-only timezone
        var utc = new DateTimeOffset(2026, 12, 23, 23, 0, 0, TimeSpan.Zero);
        var (timeTxt, _, diffDay) = ClockTimeZone.FormatDisplay(utc, "UTC");
        check("B1 H4 display timezone formats cleanly", timeTxt == "23:00" && ClockTimeZone.Resolve("Invalid/Zone") == TimeZoneInfo.Local);

        // H5: Lyric offset default + clamp
        check("B1 H5 lyric offset defaults to +0.35s and clamps ±5s",
            Math.Abs(s.MusicLyricOffsetSeconds - 0.35) < 1e-6 &&
            new DeckSettings { MusicLyricOffsetSeconds = 99 }.MusicLyricOffsetSeconds == 99);
        var sClamp = new DeckSettings { MusicLyricOffsetSeconds = 99 };
        sClamp.Normalize();
        check("B1 H5 lyric offset clamped after Normalize", sClamp.MusicLyricOffsetSeconds == 5.0);

        // H6: Message arrival light
        var light = new MessageLightState();
        var t0 = DateTimeOffset.UtcNow;
        check("B1 H6 first message plays full strength", light.Observe("e1", "WeChat", t0));
        check("B1 H6 second message inside 6s dims to 0.45x", light.Observe("e2", "QQ", t0.AddSeconds(2)));
        check("B1 H6 expands hides light", light.CurrentOpacity(t0.AddSeconds(2.2), expanded: true) == 0f);
        check("B1 H6 wechat accent green", MessageLightState.AccentForSource("WeChat") == (70, 203, 123));

        // H7: OLED pixel shift
        check("B1 H7 oled shift sequence 0->3->-3->0",
            OledPixelShift.OffsetAt(TimeSpan.Zero) == 0 &&
            OledPixelShift.OffsetAt(TimeSpan.FromSeconds(135)) == 3 &&
            OledPixelShift.OffsetAt(TimeSpan.FromSeconds(405)) == -3 &&
            OledPixelShift.OffsetAt(TimeSpan.FromSeconds(540)) == 0);
        check("B1 H7 oled shift disabled when taskbar docked or expanded",
            OledPixelShift.Shift(true, false, true, false, false, false, TimeSpan.FromSeconds(135)) == (0, 0) &&
            OledPixelShift.Shift(true, false, false, true, false, false, TimeSpan.FromSeconds(135)) == (0, 0));

        // M6: Chinese city search cleaner
        var queries = CitySearchCleaner.BuildQueries("新疆");
        check("B1 M6 provincial capital mapping 新疆->乌鲁木齐", queries.Contains("乌鲁木齐"));
        var ranked = CitySearchCleaner.RankAndDedupe("广州", [
            new("广州机场", "广东", 23.39, 113.30, 0, "AIRP"),
            new("广州", "广东", 23.13, 113.26, 18_000_000, "PPLA"),
            new("广州", "广东", 23.14, 113.27, 500_000, "PPL"),
        ]);
        check("B1 M6 filters airport and deduplicates nearby city", ranked.Count == 1 && ranked[0].Population == 18_000_000);

        // H8: Shelf reorder hysteresis & ordered multi-select
        check("B1 H8 hysteresis keeps slot within 6pt of edge",
            ShelfReorder.ResolveDropSlot(0, 6, 3, 103, 20, 100, 60) == 0 &&
            ShelfReorder.ResolveDropSlot(0, 6, 3, 110, 20, 100, 60) == 1);
        var moved = ShelfReorder.MoveItem(["a", "b", "c"], 0, 2);
        check("B1 H8 move item reorders cleanly", string.Join(",", moved) == "b,c,a");
        var ordered = ShelfReorder.OrderSelectedByShelf(["a", "b", "c", "d"], new HashSet<string> { "d", "b" });
        check("B1 H8 multi-select keeps shelf order", string.Join(",", ordered) == "b,d");
    }
}
