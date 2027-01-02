//! R1: the files of the bundle under `/admin/_static/`, with their precompressed siblings.

use laravel::http::{Request, Response, header};

use super::bundle::AdminBundle;

/// The answer to `GET /admin/_static/{*path}`: a file under `assets/` of the bundle, Brotli or gzip
/// when the client accepts it and the sibling exists, cached for a year. A file sent as it is takes
/// a byte range: Safari plays no video without one. No session, cookie or database is touched.
pub(crate) fn serve(bundle: &AdminBundle, request: &Request) -> Response {
    let raw = request
        .path()
        .strip_prefix(super::bundle::STATIC_BASE)
        .unwrap_or_default();
    let Some(path) = plain(raw) else {
        return not_found();
    };
    if path.ends_with(".gz") || path.ends_with(".br") || !path.starts_with("assets/") {
        return not_found();
    }
    let Some(plain_bytes) = bundle.file(path) else {
        return not_found();
    };
    let accepted = accepted_encodings(request.header(header::ACCEPT_ENCODING));
    let (bytes, encoding) = if accepted.0
        && let Some(bytes) = bundle.file(&format!("{path}.br"))
    {
        (bytes, Some("br"))
    } else if accepted.1
        && let Some(bytes) = bundle.file(&format!("{path}.gz"))
    {
        (bytes, Some("gzip"))
    } else {
        (plain_bytes, None)
    };
    let size = bytes.len();
    let range = match encoding {
        None if request.header(header::IF_RANGE).is_none() => {
            byte_range(request.header(header::RANGE), size)
        }
        _ => ByteRange::Whole,
    };
    let response = match range {
        ByteRange::Whole => Response::new(bytes.into_owned()).with_status(200),
        ByteRange::Part(start, end) => Response::new(bytes[start..=end].to_vec())
            .with_status(206)
            .with_header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}")),
        ByteRange::Unsatisfiable => {
            return Response::new(Vec::new())
                .with_status(416)
                .with_header(header::CONTENT_RANGE, format!("bytes */{size}"));
        }
    };
    let response = response
        .with_header(header::CONTENT_TYPE, content_type(path))
        .with_header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
        .with_header(header::VARY, "Accept-Encoding")
        .with_header(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    match encoding {
        Some(encoding) => response.with_header(header::CONTENT_ENCODING, encoding),
        None => response.with_header(header::ACCEPT_RANGES, "bytes"),
    }
}

/// The part of a file a request asks for.
#[derive(Debug, PartialEq, Eq)]
enum ByteRange {
    Whole,
    /// The first and the last byte, both included.
    Part(usize, usize),
    Unsatisfiable,
}

/// The single range of a `Range` header, by the rules of the framework's storage files: several
/// ranges, another unit or a malformed value get the whole file.
fn byte_range(header: Option<&str>, size: usize) -> ByteRange {
    let Some((start, end)) = header
        .and_then(|value| value.strip_prefix("bytes="))
        .filter(|value| !value.contains(','))
        .and_then(|value| value.split_once('-'))
    else {
        return ByteRange::Whole;
    };
    let last = size.saturating_sub(1);
    let (start, end) = match (start.parse::<usize>(), end.parse::<usize>()) {
        (Ok(start), Ok(end)) if start <= end => (start, end.min(last)),
        (Ok(start), Err(_)) if end.is_empty() => (start, last),
        (Err(_), Ok(0)) if start.is_empty() => return ByteRange::Unsatisfiable,
        (Err(_), Ok(length)) if start.is_empty() => (size.saturating_sub(length), last),
        _ => return ByteRange::Whole,
    };
    if start >= size {
        return ByteRange::Unsatisfiable;
    }
    ByteRange::Part(start, end)
}

/// The path when it is plain: no `..` or `.`-led segment, no encoded separator, no NUL.
fn plain(raw: &str) -> Option<&str> {
    if raw.contains('%') || raw.contains('\0') || raw.contains('\\') {
        return None;
    }
    raw.split('/')
        .all(|segment| !segment.is_empty() && !segment.starts_with('.'))
        .then_some(raw)
}

/// Whether the client accepts Brotli and gzip.
pub(crate) fn accepted_encodings(header: Option<&str>) -> (bool, bool) {
    let mut brotli = false;
    let mut gzip = false;
    for part in header.unwrap_or_default().split(',') {
        let mut pieces = part.split(';');
        let name = pieces
            .next()
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase();
        let refused = pieces.any(|piece| {
            piece
                .trim()
                .strip_prefix("q=")
                .is_some_and(|q| q.trim().parse::<f32>().is_ok_and(|q| q <= 0.0))
        });
        if refused {
            continue;
        }
        match name.as_str() {
            "br" => brotli = true,
            "gzip" => gzip = true,
            _ => {}
        }
    }
    (brotli, gzip)
}

/// The `Content-Type` of a file by its extension.
fn content_type(path: &str) -> &'static str {
    match path.rsplit_once('.').map(|(_, extension)| extension) {
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("json") => "application/json",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("mp4") => "video/mp4",
        Some("woff2") => "font/woff2",
        _ => "application/octet-stream",
    }
}

fn not_found() -> Response {
    Response::new("Not Found")
        .with_status(404)
        .with_header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_encodings_follow_the_accept_encoding_header() {
        assert_eq!(accepted_encodings(None), (false, false));
        assert_eq!(accepted_encodings(Some("gzip")), (false, true));
        assert_eq!(accepted_encodings(Some("br, gzip")), (true, true));
        assert_eq!(accepted_encodings(Some("br;q=0, gzip")), (false, true));
    }

    #[test]
    fn a_range_is_a_part_of_the_file() {
        for (header, expected) in [
            (None, ByteRange::Whole),
            (Some("bytes=0-1"), ByteRange::Part(0, 1)),
            (Some("bytes=4-"), ByteRange::Part(4, 9)),
            (Some("bytes=8-99"), ByteRange::Part(8, 9)),
            (Some("bytes=-3"), ByteRange::Part(7, 9)),
            (Some("bytes=-99"), ByteRange::Part(0, 9)),
            (Some("bytes=10-"), ByteRange::Unsatisfiable),
            (Some("bytes=-0"), ByteRange::Unsatisfiable),
            (Some("bytes=5-2"), ByteRange::Whole),
            (Some("bytes=0-1,4-5"), ByteRange::Whole),
            (Some("bytes=a-b"), ByteRange::Whole),
        ] {
            assert_eq!(byte_range(header, 10), expected, "{header:?}");
        }
        assert_eq!(byte_range(Some("bytes=0-"), 0), ByteRange::Unsatisfiable);
    }

    #[test]
    fn only_plain_paths_are_served() {
        assert_eq!(plain("assets/a.js"), Some("assets/a.js"));
        assert_eq!(plain("assets/%2e%2e/manifest.json"), None);
        assert_eq!(plain("assets/../manifest.json"), None);
        assert_eq!(plain("assets/"), None);
    }
}
