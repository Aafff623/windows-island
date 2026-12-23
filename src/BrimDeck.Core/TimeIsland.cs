namespace BrimDeck.Core;

// H15: Time Island — merges hourly weather, upcoming events, and todos onto a draggable timeline.
// Includes 13 isolated demo roam presets strictly separated from live user data.
public sealed record TimeIslandEntry(DateTimeOffset At, string Kind, string Title, string Detail);
public sealed record TimeIslandDemoScene(int Index, string Name, string WeatherLabel, string TempC, IReadOnlyList<string> Highlights);

public static class TimeIsland
{
    public static readonly IReadOnlyList<TimeIslandDemoScene> DemoScenes =
    [
        new(0, "清晨薄雾", "雾", "14°", ["08:30 通勤出发", "09:00 站会"]),
        new(1, "晴朗上午", "晴", "21°", ["10:00 深度编码", "喝水提醒"]),
        new(2, "午间微风", "多云", "24°", ["12:00 午饭", "12:40 散步"]),
        new(3, "午后雷阵雨", "雷雨", "26°", ["14:00 设计评审", "记得带伞"]),
        new(4, "傍晚晚霞", "晴转多云", "22°", ["18:00 下班", "18:30 健身"]),
        new(5, "夜幕星光", "晴", "17°", ["21:00 阅读", "22:30 准备休息"]),
        new(6, "寒潮小雪", "小雪", "-1°", ["注意保暖", "路面防滑"]),
        new(7, "台风预警", "暴雨", "23°", ["尽量居家", "关闭门窗"]),
        new(8, "周末漫游", "晴", "20°", ["10:30 咖啡", "15:00 看展"]),
        new(9, "长假出行", "多云", "19°", ["07:45 高铁", "酒店入住"]),
        new(10, "静音深夜", "多云", "12°", ["勿扰模式", "明日 08:00 闹钟"]),
        new(11, "大雾清晨", "大雾", "9°", ["减速慢行", "航班延误提醒"]),
        new(12, "秋高气爽", "晴", "18°", ["09:30 汇报", "16:00 复盘"]),
    ];

    public static IReadOnlyList<TimeIslandEntry> MergeAtHour(
        DateTimeOffset selectedHour,
        IEnumerable<TimeIslandEntry> liveEntries,
        TimeSpan window) =>
        liveEntries
            .Where(e => Math.Abs((e.At - selectedHour).TotalMinutes) <= window.TotalMinutes)
            .OrderBy(e => e.At)
            .ToList();
}
