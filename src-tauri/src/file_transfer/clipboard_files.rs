use std::{
    fs::File,
    io::{BufReader, Read, Seek},
    path::Path,
};

use image::{guess_format, ImageFormat};
use quick_xml::{events::Event, name::ResolveResult, NsReader};
use zip::ZipArchive;

use super::HistoryFile;

const MAX_DOCUMENT_BYTES: u64 = 20 * 1024 * 1024;
const SVG_PREFIX_BYTES: u64 = 64 * 1024;

pub(super) fn automatic_copy_paths(files: &[HistoryFile]) -> Vec<String> {
    files
        .iter()
        .filter(|file| is_copyable(Path::new(&file.path)))
        .map(|file| file.path.clone())
        .collect()
}

fn is_copyable(path: &Path) -> bool {
    let Some(extension) = path.extension().and_then(|extension| extension.to_str()) else {
        return false;
    };
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let mut header = Vec::with_capacity(32);
    if (&mut file).take(32).read_to_end(&mut header).is_err() {
        return false;
    }
    if let Ok(expected) = ImageFormat::from_path(path) {
        return guess_format(&header).is_ok_and(|found| found == expected);
    }
    if !file
        .metadata()
        .is_ok_and(|metadata| metadata.is_file() && metadata.len() <= MAX_DOCUMENT_BYTES)
        || file.rewind().is_err()
    {
        return false;
    }
    match extension.to_ascii_lowercase().as_str() {
        "pdf" => header.starts_with(b"%PDF-"),
        "rtf" => header.starts_with(b"{\\rtf"),
        "svg" => is_svg(file),
        "txt" | "md" | "csv" | "tsv" => is_text(file),
        "doc" | "dot" => has_compound_stream(file, &["WordDocument"]),
        "xls" | "xlt" => has_compound_stream(file, &["Workbook", "Book"]),
        "ppt" | "pot" | "pps" => has_compound_stream(file, &["PowerPoint Document"]),
        "docx" | "docm" | "dotx" | "dotm" => has_office_part(file, "word/document.xml"),
        "xlsx" | "xlsm" | "xltx" | "xltm" => has_office_part(file, "xl/workbook.xml"),
        "xlsb" => has_office_part(file, "xl/workbook.bin"),
        "pptx" | "pptm" | "potx" | "potm" | "ppsx" | "ppsm" => {
            has_office_part(file, "ppt/presentation.xml")
        }
        _ => false,
    }
}

fn has_compound_stream(file: File, names: &[&str]) -> bool {
    cfb::CompoundFile::open(file)
        .is_ok_and(|document| names.iter().any(|name| document.is_stream(name)))
}

fn has_office_part(file: File, part: &str) -> bool {
    let mut file = file;
    let mut signature = [0; 4];
    if file.read_exact(&mut signature).is_err()
        || &signature != b"PK\x03\x04"
        || file.rewind().is_err()
    {
        return false;
    }
    ZipArchive::new(file).is_ok_and(|archive| {
        archive.index_for_name("[Content_Types].xml").is_some()
            && archive.index_for_name(part).is_some()
    })
}

fn is_svg(file: File) -> bool {
    let mut reader = NsReader::from_reader(BufReader::new(file.take(SVG_PREFIX_BYTES)));
    let mut buffer = Vec::new();
    loop {
        match reader.read_resolved_event_into(&mut buffer) {
            Ok((namespace, Event::Start(element) | Event::Empty(element))) => {
                return element.local_name().as_ref() == b"svg"
                    && matches!(namespace, ResolveResult::Bound(ns) if ns.as_ref() == b"http://www.w3.org/2000/svg");
            }
            Ok((_, Event::Decl(_) | Event::PI(_) | Event::Comment(_) | Event::DocType(_))) => {}
            Ok((_, Event::Text(text))) if text.iter().all(u8::is_ascii_whitespace) => {}
            _ => return false,
        }
        buffer.clear();
    }
}

fn is_text(file: File) -> bool {
    let mut bytes = Vec::new();
    if file
        .take(MAX_DOCUMENT_BYTES + 1)
        .read_to_end(&mut bytes)
        .is_err()
        || bytes.len() as u64 > MAX_DOCUMENT_BYTES
    {
        return false;
    }
    let is_text_char = |ch: char| !ch.is_control() || matches!(ch, '\t' | '\r' | '\n' | '\u{000c}');
    if let Some(content) = bytes
        .strip_prefix(b"\xff\xfe")
        .or_else(|| bytes.strip_prefix(b"\xfe\xff"))
    {
        let (pairs, remainder) = content.as_chunks::<2>();
        if !remainder.is_empty() {
            return false;
        }
        let units = pairs.iter().map(|&pair| {
            if bytes[0] == 0xff {
                u16::from_le_bytes(pair)
            } else {
                u16::from_be_bytes(pair)
            }
        });
        char::decode_utf16(units).all(|ch| ch.is_ok_and(is_text_char))
    } else {
        std::str::from_utf8(&bytes).is_ok_and(|text| text.chars().all(is_text_char))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::{write::SimpleFileOptions, ZipWriter};

    fn write_zip(path: &Path, parts: &[&str]) {
        let mut archive = ZipWriter::new(File::create(path).unwrap());
        for part in parts {
            archive
                .start_file(*part, SimpleFileOptions::default())
                .unwrap();
            archive.write_all(b"<part/>").unwrap();
        }
        archive.finish().unwrap();
    }

    #[test]
    fn copies_supported_images_and_documents_together() {
        let dir = tempfile::tempdir().unwrap();
        let files = [
            ("photo.PNG", b"\x89PNG\r\n\x1a\nplaceholder".as_slice()),
            (
                "chart.svg",
                br#"<?xml version="1.0"?><!-- Chart --><svg xmlns="http://www.w3.org/2000/svg"/>"#,
            ),
            ("report.PDF", b"%PDF-1.7\n"),
            ("notes.md", "会议记录\n".as_bytes()),
            ("table.csv", b"\xff\xfea\0,\0b\0\n\0"),
            ("summary.rtf", b"{\\rtf1 summary}"),
            ("installer.exe", b"MZ\0binary"),
            ("renamed.exe", b"%PDF-1.7\n"),
            ("fake.png", b"MZ\0binary"),
            ("fake.svg", b"<document><svg/></document>"),
            ("fake.pdf", b"MZ\0binary"),
            ("fake.txt", b"PK\x03\x04\0binary"),
        ]
        .map(|(name, bytes)| {
            let path = dir.path().join(name);
            std::fs::write(&path, bytes).unwrap();
            HistoryFile {
                name: name.into(),
                path: path.to_string_lossy().into_owned(),
                size: bytes.len() as u64,
            }
        });
        let expected = files[..6]
            .iter()
            .map(|file| file.path.clone())
            .collect::<Vec<_>>();
        assert_eq!(automatic_copy_paths(&files), expected);
        assert_eq!(
            automatic_copy_paths(&files[2..3]),
            vec![files[2].path.clone()]
        );
        assert!(automatic_copy_paths(&files[6..]).is_empty());
    }

    #[test]
    fn distinguishes_office_documents_from_archives_and_installers() {
        let dir = tempfile::tempdir().unwrap();
        for (name, part) in [
            ("report.docx", "word/document.xml"),
            ("table.xlsx", "xl/workbook.xml"),
            ("slides.pptx", "ppt/presentation.xml"),
        ] {
            let path = dir.path().join(name);
            write_zip(&path, &["[Content_Types].xml", part]);
            assert!(is_copyable(&path), "{name}");
        }
        let fake = dir.path().join("fake.docx");
        write_zip(&fake, &["AndroidManifest.xml", "classes.dex"]);
        assert!(!is_copyable(&fake));
        let self_extracting = dir.path().join("self-extracting.docx");
        let mut file = File::create(&self_extracting).unwrap();
        file.write_all(b"MZ binary").unwrap();
        let mut archive = ZipWriter::new(file);
        for part in ["[Content_Types].xml", "word/document.xml"] {
            archive
                .start_file(part, SimpleFileOptions::default())
                .unwrap();
        }
        archive.finish().unwrap();
        assert!(!is_copyable(&self_extracting));
        let old = dir.path().join("report.doc");
        let renamed_installer = dir.path().join("installer.doc");
        for (path, stream) in [
            (&old, "/WordDocument"),
            (&renamed_installer, "/_StringPool"),
        ] {
            cfb::create(path)
                .unwrap()
                .create_stream(stream)
                .unwrap()
                .write_all(b"stream")
                .unwrap();
        }
        assert!(is_copyable(&old));
        assert!(!is_copyable(&renamed_installer));
    }

    #[test]
    fn skips_oversize_documents_and_missing_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("large.pdf");
        let mut file = File::create(&path).unwrap();
        file.write_all(b"%PDF-1.7").unwrap();
        file.set_len(MAX_DOCUMENT_BYTES).unwrap();
        assert!(is_copyable(&path));
        file.set_len(MAX_DOCUMENT_BYTES + 1).unwrap();
        assert!(!is_copyable(&path));
        assert!(!is_copyable(&dir.path().join("missing.png")));
    }
}
