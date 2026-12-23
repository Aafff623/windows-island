namespace BrimDeck.Core;

// M6 (D5): Chinese city query cleaning, provincial capital mapping, non-residential filtering,
// population ranking, and near-duplicate deduplication. Keeps Windows Island's existing location chain intact.
public sealed record CleanedCityCandidate(
    string Name,
    string Region,
    double Latitude,
    double Longitude,
    int Population,
    string FeatureCode = "PPL");

public static class CitySearchCleaner
{
    private static readonly Dictionary<string, string> ProvincialCapitals = new(StringComparer.Ordinal)
    {
        ["北京"] = "北京", ["天津"] = "天津", ["上海"] = "上海", ["重庆"] = "重庆",
        ["河北"] = "石家庄", ["山西"] = "太原", ["辽宁"] = "沈阳", ["吉林"] = "长春",
        ["黑龙江"] = "哈尔滨", ["江苏"] = "南京", ["浙江"] = "杭州", ["安徽"] = "合肥",
        ["福建"] = "福州", ["江西"] = "南昌", ["山东"] = "济南", ["河南"] = "郑州",
        ["湖北"] = "武汉", ["湖南"] = "长沙", ["广东"] = "广州", ["海南"] = "海口",
        ["四川"] = "成都", ["贵州"] = "贵阳", ["云南"] = "昆明", ["陕西"] = "西安",
        ["甘肃"] = "兰州", ["青海"] = "西宁", ["台湾"] = "台北",
        ["内蒙古"] = "呼和浩特", ["广西"] = "南宁", ["西藏"] = "拉萨", ["宁夏"] = "银川", ["新疆"] = "乌鲁木齐",
        ["香港"] = "香港", ["澳门"] = "澳门",
    };

    private static readonly string[] AdminSuffixes = ["特别行政区", "壮族自治区", "回族自治区", "维吾尔自治区", "自治区", "自治州", "地区", "省", "市", "县", "区"];
    private static readonly HashSet<string> ExcludedFeatures = new(StringComparer.OrdinalIgnoreCase)
    {
        "AIRP", "AIRB", "AIRF", "RSTN", "BUSTN", "HTL", "MALL", "SCH", "UNIV", "HOSP",
    };

    public static IReadOnlyList<string> BuildQueries(string rawInput)
    {
        var input = (rawInput ?? "").Trim();
        if (input.Length == 0) return [];

        var list = new List<string>();
        void Add(string q)
        {
            if (!string.IsNullOrWhiteSpace(q) && !list.Contains(q, StringComparer.OrdinalIgnoreCase))
                list.Add(q);
        }

        string stripped = StripSuffix(input);
        if (ProvincialCapitals.TryGetValue(stripped, out var capital) && capital != input)
            Add(capital);

        if (stripped.Length == 2 && IsAllCjk(stripped) && !stripped.EndsWith('市'))
            Add(stripped + "市");

        Add(stripped);
        Add(input);
        return list;
    }

    public static string StripSuffix(string name)
    {
        foreach (var suffix in AdminSuffixes)
        {
            if (name.EndsWith(suffix, StringComparison.Ordinal) && name.Length - suffix.Length >= 2)
                return name[..^suffix.Length];
        }
        return name;
    }

    public static bool IsResidentialFeature(string? featureCode)
    {
        if (string.IsNullOrWhiteSpace(featureCode)) return true;
        return !ExcludedFeatures.Contains(featureCode.Trim());
    }

    public static IReadOnlyList<CleanedCityCandidate> RankAndDedupe(string query, IEnumerable<CleanedCityCandidate> candidates)
    {
        string target = StripSuffix((query ?? "").Trim());
        var filtered = candidates
            .Where(c => IsResidentialFeature(c.FeatureCode))
            .OrderByDescending(c =>
            {
                string cn = StripSuffix(c.Name.Trim());
                return string.Equals(cn, target, StringComparison.OrdinalIgnoreCase) ? 1 : 0;
            })
            .ThenByDescending(c => c.Population)
            .ToList();

        var result = new List<CleanedCityCandidate>();
        foreach (var c in filtered)
        {
            bool dup = result.Any(existing =>
                string.Equals(StripSuffix(existing.Name), StripSuffix(c.Name), StringComparison.OrdinalIgnoreCase) &&
                Math.Abs(existing.Latitude - c.Latitude) < 0.05 &&
                Math.Abs(existing.Longitude - c.Longitude) < 0.05);
            if (!dup) result.Add(c);
        }
        return result;
    }

    private static bool IsAllCjk(string s) => s.All(ch => ch >= 0x4E00 && ch <= 0x9FFF);
}
