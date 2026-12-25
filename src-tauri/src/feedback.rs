//! Feedback from the app (src/views/feedback.ts): what somebody wrote, the pictures they attached and
//! the details about their Fumen shown there go to fumen.dertesti.dev, which passes them on to
//! Fumen's maker on Discord (site/server.mjs, /api/feedback). Only when they press Send, and only
//! with the online features on. The install's random number goes along for the block check; the
//! site doesn't pass it on.

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

#[derive(Serialize, Deserialize, Debug)]
pub struct Feedback {
    /// "bug", "idea" or "other"
    kind: String,
    text: String,
    /// how to answer them, when they want that
    contact: String,
    /// label and value pairs, as shown before sending
    data: Vec<(String, String)>,
    errors: Vec<String>,
    /// JPEGs as base64
    images: Vec<String>,
}

pub fn send(data_dir: &Path, site: &str, feedback: &Feedback) -> Result<()> {
    let mut body = serde_json::to_value(feedback)?;
    body["version"] = env!("CARGO_PKG_VERSION").into();
    if let Some(install) = crate::ping::install_id(data_dir) {
        body["install"] = install.into();
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .user_agent(crate::downloads::USER_AGENT)
        // pictures over a slow line take a while
        .timeout_global(Some(Duration::from_secs(90)))
        .https_only(cfg!(not(test)))
        .http_status_as_error(false)
        .build()
        .into();
    let mut res = crate::online::signed(agent.post(&format!("{site}/api/feedback")), "POST", "/api/feedback")
        .header("Content-Type", "application/json")
        .send(body.to_string())
        .map_err(|_| Error::known("feedback-failed", "fumen.dertesti.dev didn't answer. Try again in a moment."))?;
    let status = res.status().as_u16();
    if (200..300).contains(&status) {
        return Ok(());
    }
    let said: serde_json::Value = res.body_mut().read_to_string().ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    Err(Error::known("feedback-failed", said["message"].as_str().unwrap_or("fumen.dertesti.dev couldn't take it. Try again in a moment.").to_string()))
}

/// What the window's page shows, as a PNG: only Fumen's own page, never what else is on the screen.
#[cfg(windows)]
pub async fn picture(window: &tauri::WebviewWindow) -> Result<Vec<u8>> {
    use webview2_com::CapturePreviewCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG;
    use windows::Win32::System::Com::{IStream, STATFLAG_NONAME, STATSTG, STREAM_SEEK_SET};
    use windows::Win32::UI::Shell::SHCreateMemStream;

    fn read(stream: &IStream) -> windows::core::Result<Vec<u8>> {
        unsafe {
            let mut stat = STATSTG::default();
            stream.Stat(&mut stat, STATFLAG_NONAME)?;
            stream.Seek(0, STREAM_SEEK_SET, None)?;
            let mut out = vec![0u8; stat.cbSize as usize];
            let mut done = 0usize;
            while done < out.len() {
                let mut n = 0u32;
                stream.Read(out[done..].as_mut_ptr().cast(), (out.len() - done).min(1 << 24) as u32, Some(&mut n)).ok()?;
                if n == 0 {
                    break;
                }
                done += n as usize;
            }
            out.truncate(done);
            Ok(out)
        }
    }

    let failed = || Error::known("no-picture", "The picture of this page didn't work.");
    let (tx, rx) = futures::channel::oneshot::channel::<Option<Vec<u8>>>();
    window.with_webview(move |wv| {
        // dropped without an answer when anything here fails: that ends the wait below
        let _ = (|| -> windows::core::Result<()> {
            unsafe {
                let page = wv.controller().CoreWebView2()?;
                let stream = SHCreateMemStream(None).ok_or_else(windows::core::Error::from_thread)?;
                let kept = stream.clone();
                let done = CapturePreviewCompletedHandler::create(Box::new(move |result| {
                    let _ = tx.send(result.and_then(|_| read(&kept)).ok());
                    Ok(())
                }));
                page.CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, &stream, &done)
            }
        })();
    })?;
    rx.await.ok().flatten().filter(|b| !b.is_empty()).ok_or_else(failed)
}

#[cfg(not(windows))]
pub async fn picture(_window: &tauri::WebviewWindow) -> Result<Vec<u8>> {
    Err(Error::known("no-picture", "The picture of this page didn't work."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[test]
    fn goes_to_the_site_and_says_why_not() {
        let dir = std::env::temp_dir().join(format!("fumen-feedback-{}", std::process::id()));
        let got: Arc<Mutex<Vec<serde_json::Value>>> = Default::default();
        let seen = got.clone();
        let site = crate::test_http::mock(Box::new(move |method, path, _, body| {
            assert_eq!((method, path), ("POST", "/api/feedback"));
            let v: serde_json::Value = serde_json::from_str(body).unwrap();
            let full = v["text"] == "too much";
            seen.lock().unwrap().push(v);
            if full { (429, r#"{"error":"slow_down","message":"Wait a minute."}"#.into()) } else { (204, String::new()) }
        }));
        let mut f = Feedback { kind: "bug".into(), text: "It broke".into(), contact: "me".into(), data: vec![("Page".into(), "home".into())], errors: vec![], images: vec!["AAAA".into()] };
        send(&dir, &site, &f).unwrap();
        {
            let g = got.lock().unwrap();
            assert_eq!(g[0]["text"], "It broke");
            assert_eq!(g[0]["data"][0][1], "home");
            assert_eq!(g[0]["version"], env!("CARGO_PKG_VERSION"));
            assert_eq!(g[0]["install"].as_str().unwrap().len(), 32);
        }
        f.text = "too much".into();
        assert_eq!(send(&dir, &site, &f).unwrap_err().to_string(), "Wait a minute.");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
