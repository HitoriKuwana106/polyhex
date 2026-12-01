package com.polyhex.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.documentfile.provider.DocumentFile;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * PolyHex device folder.
 *
 * The web app stores the user's notes as real files, but a WebView cannot open a
 * folder (no File System Access API). This plugin shows Android's own folder
 * picker once and keeps the granted tree URI with a persistable permission, so
 * the same folder keeps working after every restart - the way Obsidian behaves.
 */
@CapacitorPlugin(
    name = "SafStorage",
    permissions = {
        @Permission(strings = { android.Manifest.permission.READ_MEDIA_IMAGES }, alias = "images"),
        @Permission(strings = { android.Manifest.permission.READ_EXTERNAL_STORAGE }, alias = "storage")
    }
)
public class SafStoragePlugin extends Plugin {

    private static final String PREFS = "polyhex_saf";
    private static final String KEY_URI = "treeUri";
    private static final String KEY_NAME = "treeName";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /* ------------------------------------------------------------------ tree -- */

    private DocumentFile root() {
        String stored = prefs().getString(KEY_URI, null);
        if (stored == null) return null;
        try {
            DocumentFile dir = DocumentFile.fromTreeUri(getContext(), Uri.parse(stored));
            if (dir == null || !dir.canRead() || !dir.isDirectory()) return null;
            return dir;
        } catch (Exception error) {
            return null;
        }
    }

    private static String[] parts(String path) {
        if (path == null) return new String[0];
        String clean = path.replaceAll("^/+", "").replaceAll("/+$", "");
        if (clean.isEmpty()) return new String[0];
        return clean.split("/");
    }

    private static String parentOf(String path) {
        String clean = path == null ? "" : path.replaceAll("^/+", "").replaceAll("/+$", "");
        int cut = clean.lastIndexOf('/');
        return cut < 0 ? "" : clean.substring(0, cut);
    }

    private static String nameOf(String path) {
        String clean = path == null ? "" : path.replaceAll("^/+", "").replaceAll("/+$", "");
        int cut = clean.lastIndexOf('/');
        return cut < 0 ? clean : clean.substring(cut + 1);
    }

    /** Mime type by extension: some providers append one when it is unknown. */
    private static String mimeFor(String name) {
        String lower = name.toLowerCase();
        if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "text/markdown";
        if (lower.endsWith(".txt") || lower.endsWith(".nomedia")) return "text/plain";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".csv")) return "text/csv";
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".zip")) return "application/zip";
        return "application/octet-stream";
    }

    private DocumentFile dirAt(String path, boolean create) {
        DocumentFile dir = root();
        if (dir == null) return null;
        for (String part : parts(path)) {
            DocumentFile next = dir.findFile(part);
            if (next != null && next.isDirectory()) {
                dir = next;
                continue;
            }
            if (!create) return null;
            next = dir.createDirectory(part);
            if (next == null) return null;
            dir = next;
        }
        return dir;
    }

    private DocumentFile fileAt(String path, boolean create) {
        String name = nameOf(path);
        if (name.isEmpty()) return null;
        DocumentFile dir = dirAt(parentOf(path), create);
        if (dir == null) return null;
        DocumentFile file = dir.findFile(name);
        if (file != null) {
            if (file.isDirectory()) return null;
            return file;
        }
        if (!create) return null;
        return dir.createFile(mimeFor(name), name);
    }

    private String displayName(Uri uri) {
        try {
            DocumentFile dir = DocumentFile.fromTreeUri(getContext(), uri);
            if (dir != null && dir.getName() != null) return dir.getName();
        } catch (Exception ignored) {
            /* fall through to the path tail */
        }
        String value = uri.getLastPathSegment();
        if (value == null) return "Device folder";
        int colon = value.indexOf(':');
        if (colon >= 0) value = value.substring(colon + 1);
        int slash = value.lastIndexOf('/');
        if (slash >= 0) value = value.substring(slash + 1);
        return value.isEmpty() ? "Device folder" : value;
    }

    /* --------------------------------------------------------------- picker -- */

    @PluginMethod
    public void pick(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        intent.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        intent.addFlags(Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(call, intent, "pickResult");
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            call.reject("No folder was chosen.");
            return;
        }
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        if (uri == null) {
            call.reject("No folder was chosen.");
            return;
        }
        try {
            getContext().getContentResolver().takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            );
        } catch (SecurityException error) {
            call.reject("Android did not keep access to that folder. Pick a folder on this device (not a cloud drive).");
            return;
        }
        prefs().edit().putString(KEY_URI, uri.toString()).putString(KEY_NAME, displayName(uri)).apply();
        JSObject out = new JSObject();
        out.put("connected", true);
        out.put("name", prefs().getString(KEY_NAME, "Device folder"));
        call.resolve(out);
    }

    @PluginMethod
    public void state(PluginCall call) {
        JSObject out = new JSObject();
        out.put("connected", root() != null);
        out.put("name", prefs().getString(KEY_NAME, ""));
        call.resolve(out);
    }

    @PluginMethod
    public void forget(PluginCall call) {
        String stored = prefs().getString(KEY_URI, null);
        if (stored != null) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(
                    Uri.parse(stored),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                );
            } catch (Exception ignored) {
                /* the grant may already be gone */
            }
        }
        prefs().edit().remove(KEY_URI).remove(KEY_NAME).apply();
        call.resolve();
    }

    /* ---------------------------------------------------------------- files -- */

    @PluginMethod
    public void readDir(PluginCall call) {
        String path = call.getString("path", "");
        DocumentFile dir = dirAt(path, false);
        JSArray entries = new JSArray();
        if (dir != null) {
            DocumentFile[] children = dir.listFiles();
            for (DocumentFile child : children) {
                if (child.getName() == null) continue;
                JSObject entry = new JSObject();
                entry.put("name", child.getName());
                entry.put("kind", child.isDirectory() ? "directory" : "file");
                entries.put(entry);
            }
        }
        JSObject out = new JSObject();
        out.put("entries", entries);
        call.resolve(out);
    }

    @PluginMethod
    public void readFile(PluginCall call) {
        DocumentFile file = fileAt(call.getString("path", ""), false);
        if (file == null) {
            call.reject("File not found");
            return;
        }
        try (InputStream in = getContext().getContentResolver().openInputStream(file.getUri())) {
            if (in == null) {
                call.reject("File not found");
                return;
            }
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int read;
            while ((read = in.read(chunk)) > 0) buffer.write(chunk, 0, read);
            JSObject out = new JSObject();
            out.put("data", new String(buffer.toByteArray(), StandardCharsets.UTF_8));
            call.resolve(out);
        } catch (Exception error) {
            call.reject("Could not read " + nameOf(call.getString("path", "")) + ": " + error.getMessage());
        }
    }

    @PluginMethod
    public void readBlob(PluginCall call) {
        DocumentFile file = fileAt(call.getString("path", ""), false);
        if (file == null) {
            call.reject("File not found");
            return;
        }
        try (InputStream in = getContext().getContentResolver().openInputStream(file.getUri())) {
            if (in == null) {
                call.reject("File not found");
                return;
            }
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int read;
            while ((read = in.read(chunk)) > 0) buffer.write(chunk, 0, read);
            JSObject out = new JSObject();
            out.put("data", Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP));
            out.put("type", file.getType() == null ? "application/octet-stream" : file.getType());
            call.resolve(out);
        } catch (Exception error) {
            call.reject("Could not read " + nameOf(call.getString("path", "")));
        }
    }

    @PluginMethod
    public void writeFile(PluginCall call) {
        String path = call.getString("path", "");
        String data = call.getString("data", "");
        write(call, path, data.getBytes(StandardCharsets.UTF_8), false);
    }

    @PluginMethod
    public void writeBinary(PluginCall call) {
        String path = call.getString("path", "");
        try {
            write(call, path, Base64.decode(call.getString("data", ""), Base64.DEFAULT), true);
        } catch (IllegalArgumentException error) {
            call.reject("That file could not be decoded.");
        }
    }

    private void write(PluginCall call, String path, byte[] bytes, boolean binary) {
        DocumentFile file = fileAt(path, true);
        if (file == null) {
            call.reject("Could not create " + nameOf(path));
            return;
        }
        try (OutputStream out = getContext().getContentResolver().openOutputStream(file.getUri(), "wt")) {
            if (out == null) {
                call.reject("Could not write " + nameOf(path));
                return;
            }
            out.write(bytes);
            out.flush();
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not write " + nameOf(path) + ": " + error.getMessage());
        }
    }

    /* fileAt() answers null for a folder, so deleting one used to be a silent
       no-op: a move copied everything and left the original behind, and every
       launch made another “Name 2” copy of it. Folders are removed here, and
       recursively, so a move really moves. */
    @PluginMethod
    public void remove(PluginCall call) {
        String path = call.getString("path", "");
        if (parts(path).length == 0) {
            call.resolve();
            return;
        }
        DocumentFile dir = dirAt(path, false);
        if (dir != null) {
            if (deleteTree(dir)) call.resolve();
            else call.reject("Could not delete " + nameOf(path));
            return;
        }
        DocumentFile file = fileAt(path, false);
        if (file == null) {
            call.resolve();
            return;
        }
        if (file.delete()) call.resolve();
        else call.reject("Could not delete " + nameOf(path));
    }

    private boolean deleteTree(DocumentFile target) {
        if (target.isDirectory()) {
            DocumentFile[] children = target.listFiles();
            for (DocumentFile child : children) deleteTree(child);
        }
        try {
            return target.delete();
        } catch (Exception error) {
            return false;
        }
    }

    @PluginMethod
    public void mkdir(PluginCall call) {
        dirAt(call.getString("path", ""), true);
        call.resolve();
    }

    @PluginMethod
    public void stat(PluginCall call) {
        String path = call.getString("path", "");
        String kind = null;
        if (parts(path).length == 0) {
            kind = "directory";
        } else {
            DocumentFile dir = dirAt(path, false);
            if (dir != null) {
                kind = "directory";
            } else {
                DocumentFile file = fileAt(path, false);
                if (file != null) kind = "file";
            }
        }
        JSObject out = new JSObject();
        if (kind == null) out.put("kind", JSObject.NULL);
        else out.put("kind", kind);
        call.resolve(out);
    }

    /** File count and byte size for the whole folder, for Settings. */
    @PluginMethod
    public void stats(PluginCall call) {
        JSObject out = new JSObject();
        DocumentFile root = root();
        long[] totals = new long[] { 0, 0 };
        if (root != null) walk(root, totals);
        out.put("files", totals[0]);
        out.put("bytes", totals[1]);
        call.resolve(out);
    }

    private void walk(DocumentFile dir, long[] totals) {
        DocumentFile[] children = dir.listFiles();
        for (DocumentFile child : children) {
            if (child.isDirectory()) {
                walk(child, totals);
            } else {
                totals[0] += 1;
                totals[1] += child.length();
            }
        }
    }

    /* ----------------------------------------------------------- permissions -- */

    private String filePermissionAlias() {
        return Build.VERSION.SDK_INT >= 33 ? "images" : "storage";
    }

    @PluginMethod
    public void checkFileAccess(PluginCall call) {
        JSObject out = new JSObject();
        out.put("granted", getPermissionState(filePermissionAlias()) == PermissionState.GRANTED);
        call.resolve(out);
    }

    @PluginMethod
    public void requestFileAccess(PluginCall call) {
        String alias = filePermissionAlias();
        if (getPermissionState(alias) == PermissionState.GRANTED) {
            JSObject out = new JSObject();
            out.put("granted", true);
            call.resolve(out);
            return;
        }
        requestPermissionForAlias(alias, call, "fileAccessResult");
    }

    @PermissionCallback
    private void fileAccessResult(PluginCall call) {
        JSObject out = new JSObject();
        out.put("granted", getPermissionState(filePermissionAlias()) == PermissionState.GRANTED);
        call.resolve(out);
    }
}
