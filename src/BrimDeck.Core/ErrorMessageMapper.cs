namespace BrimDeck.Core;

// G15: Dual-layer error mapper converting raw English/technical exception messages into concise
// plain-Chinese user messages with recovery guidance while keeping the raw string for diagnostics.
// Clean-room C# implementation inspired by DotIsle diagnostics/usererr.go (MIT License).
public sealed record MappedUserError(string Summary, string Raw);

public static class ErrorMessageMapper
{
    public static MappedUserError Map(string action, string? raw)
    {
        string trimmed = (raw ?? "").Trim();
        if (trimmed.Length == 0)
            return new($"{action}失败，请稍后重试。", "");

        string lower = trimmed.ToLowerInvariant();
        if (ContainsAny(lower, "timeout", "timed out", "deadline exceeded", "pipe", "connection reset", "connection refused", "closed"))
            return new("连接超时或暂时中断，请确认网络或服务状态后重试。", trimmed);

        if (ContainsAny(lower, "access is denied", "is denied", "permission denied", "access denied", "unauthorizedaccess", "sharing violation", "being used by another process"))
            return new("权限不足或文件正被占用，请关闭占用程序或检查目录权限后重试。", trimmed);

        if (ContainsAny(lower, "no space left", "disk full", "not enough space"))
            return new("磁盘空间不足，请清理空间后重试。", trimmed);

        if (ContainsAny(lower, "no such file", "cannot find the file", "cannot find the path", "file does not exist", "directorynotfound"))
            return new("未找到所需的文件或目录，请确认路径存在后重试。", trimmed);

        if (ContainsAny(lower, "json", "unmarshal", "unexpected end", "syntax error", "decode", "parse"))
            return new("本地配置或数据格式异常，请稍后重试；若反复出现可导出诊断包排查。", trimmed);

        if (ContainsAny(lower, "authentication failed", "invalid credentials", "login failed", "unauthorized", "401", "403", "forbidden", "imap", "sasl"))
            return new("账号验证未通过，请核对凭据或授权码后重试。", trimmed);

        if (ContainsAny(lower, "tls", "ssl", "x509", "certificate", "no such host", "network is unreachable", "socket"))
            return new("网络连接失败，请检查网络、代理设置或服务器地址后重试。", trimmed);

        return new($"{action}未完成，请稍后重试；展开详情可查看原始错误信息。", trimmed);
    }

    private static bool ContainsAny(string haystack, params string[] needles)
    {
        foreach (var needle in needles)
            if (haystack.Contains(needle, StringComparison.Ordinal)) return true;
        return false;
    }
}
