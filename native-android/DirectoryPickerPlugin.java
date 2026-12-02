package com.hawa.engine;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.documentfile.provider.DocumentFile;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * SAF: اختيار مجلد + إنشاء مجلدات فرعية + قراءة/كتابة ملفات
 * داخل الشجرة المختارة (قائمة الألعاب / المشاريع / التقدم).
 */
@CapacitorPlugin(name = "HawaDir")
public class DirectoryPickerPlugin extends Plugin {

    private static final String PREFS = "hawa_dirs";
    private String pendingExportB64 = null;
    private String pendingExportName = null;

    @PluginMethod
    public void pickDirectory(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        try {
            intent.putExtra("android.content.extra.SHOW_ADVANCED", true);
        } catch (Exception ignored) {}
        try {
            startActivityForResult(call, intent, "onDirPicked");
        } catch (Exception e) {
            call.reject("تعذر فتح اختيار المجلد: " + e.getMessage());
        }
    }

    @ActivityCallback
    private void onDirPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("cancelled");
            return;
        }
        Intent data = result.getData();
        Uri uri = data.getData();
        if (uri == null) {
            call.reject("cancelled");
            return;
        }
        try {
            final int takeFlags = data.getFlags()
                & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            getContext().getContentResolver().takePersistableUriPermission(uri, takeFlags);
        } catch (Exception ignored) {}

        String name = folderDisplayName(uri);
        SharedPreferences sp = getContext().getSharedPreferences(PREFS, Activity.MODE_PRIVATE);
        sp.edit().putString("last_tree", uri.toString()).putString("last_name", name).apply();

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("uri", uri.toString());
        ret.put("name", name);
        ret.put("path", name);
        call.resolve(ret);
    }

    @PluginMethod
    public void getLastDirectory(PluginCall call) {
        SharedPreferences sp = getContext().getSharedPreferences(PREFS, Activity.MODE_PRIVATE);
        String uri = sp.getString("last_tree", null);
        String name = sp.getString("last_name", null);
        JSObject ret = new JSObject();
        ret.put("ok", uri != null);
        if (uri != null) {
            ret.put("uri", uri);
            ret.put("name", name != null ? name : "مجلد");
            ret.put("path", name != null ? name : "مجلد");
        }
        call.resolve(ret);
    }


    /** حفظ ملف واحد عبر نافذة النظام (Downloads / أي مكان) — ACTION_CREATE_DOCUMENT */
    @PluginMethod
    public void createDocument(PluginCall call) {
        String fileName = call.getString("fileName", "hawa-export.zip");
        String mime = call.getString("mime", "application/zip");
        String dataB64 = call.getString("data");
        if (dataB64 == null || dataB64.length() == 0) {
            call.reject("data (base64) مطلوب");
            return;
        }
        this.pendingExportB64 = dataB64;
        this.pendingExportName = fileName;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime != null ? mime : "application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, fileName != null ? fileName : "export.bin");
        try {
            startActivityForResult(call, intent, "onDocCreated");
        } catch (Exception e) {
            call.reject("تعذر فتح حفظ الملف: " + e.getMessage());
        }
    }

    @ActivityCallback
    private void onDocCreated(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("cancelled");
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null) {
            call.reject("cancelled");
            return;
        }
        String b64 = this.pendingExportB64;
        this.pendingExportB64 = null;
        if (b64 == null || b64.length() == 0) {
            try { b64 = call.getString("data"); } catch (Exception ignored) {}
        }
        if (b64 == null || b64.length() == 0) {
            call.reject("لا توجد بيانات للكتابة");
            return;
        }
        try {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            OutputStream os = getContext().getContentResolver().openOutputStream(uri, "wt");
            if (os == null) {
                call.reject("تعذر الكتابة");
                return;
            }
            try {
                os.write(bytes);
                os.flush();
            } finally {
                os.close();
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("uri", uri.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("createDocument: " + e.getMessage());
        }
    }

    @PluginMethod
    public void ensureDirs(PluginCall call) {
        String treeUri = call.getString("uri");
        if (treeUri == null || treeUri.length() == 0) {
            call.reject("uri مطلوب");
            return;
        }
        JSArray dirs = call.getArray("dirs");
        if (dirs == null || dirs.length() == 0) {
            call.reject("dirs مطلوب");
            return;
        }
        try {
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUri));
            if (root == null || !root.canWrite()) {
                call.reject("لا يمكن الكتابة في المجلد");
                return;
            }
            JSArray created = new JSArray();
            for (int i = 0; i < dirs.length(); i++) {
                String rel = String.valueOf(dirs.get(i));
                DocumentFile d = ensurePath(root, rel, true);
                if (d != null) created.put(rel);
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("created", created);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("ensureDirs: " + e.getMessage());
        }
    }

    @PluginMethod
    public void writeText(PluginCall call) {
        String treeUri = call.getString("uri");
        String relPath = call.getString("path");
        String content = call.getString("content");
        if (treeUri == null || relPath == null) {
            call.reject("uri و path مطلوبان");
            return;
        }
        if (content == null) content = "";
        try {
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUri));
            if (root == null) {
                call.reject("مجلد غير صالح");
                return;
            }
            DocumentFile file = ensureFile(root, relPath);
            if (file == null) {
                call.reject("تعذر إنشاء الملف: " + relPath);
                return;
            }
            OutputStream os = getContext().getContentResolver().openOutputStream(file.getUri(), "wt");
            if (os == null) {
                call.reject("تعذر فتح الملف للكتابة");
                return;
            }
            try {
                os.write(content.getBytes(StandardCharsets.UTF_8));
                os.flush();
            } finally {
                os.close();
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("path", relPath);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("writeText: " + e.getMessage());
        }
    }

    @PluginMethod
    public void writeBase64(PluginCall call) {
        String treeUri = call.getString("uri");
        String relPath = call.getString("path");
        String b64 = call.getString("data");
        if (treeUri == null || relPath == null || b64 == null) {
            call.reject("uri و path و data مطلوبون");
            return;
        }
        try {
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUri));
            if (root == null) {
                call.reject("مجلد غير صالح");
                return;
            }
            DocumentFile file = ensureFile(root, relPath);
            if (file == null) {
                call.reject("تعذر إنشاء الملف");
                return;
            }
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            OutputStream os = getContext().getContentResolver().openOutputStream(file.getUri(), "wt");
            if (os == null) {
                call.reject("تعذر فتح الملف للكتابة");
                return;
            }
            try {
                os.write(bytes);
                os.flush();
            } finally {
                os.close();
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("path", relPath);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("writeBase64: " + e.getMessage());
        }
    }

    @PluginMethod
    public void readText(PluginCall call) {
        String treeUri = call.getString("uri");
        String relPath = call.getString("path");
        if (treeUri == null || relPath == null) {
            call.reject("uri و path مطلوبان");
            return;
        }
        try {
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUri));
            if (root == null) {
                call.reject("مجلد غير صالح");
                return;
            }
            DocumentFile file = findPath(root, relPath);
            if (file == null || !file.isFile()) {
                call.reject("الملف غير موجود: " + relPath);
                return;
            }
            InputStream is = getContext().getContentResolver().openInputStream(file.getUri());
            if (is == null) {
                call.reject("تعذر قراءة الملف");
                return;
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                char[] buf = new char[8192];
                int n;
                while ((n = br.read(buf)) >= 0) sb.append(buf, 0, n);
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("content", sb.toString());
            ret.put("path", relPath);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("readText: " + e.getMessage());
        }
    }

    @PluginMethod
    public void listDir(PluginCall call) {
        String treeUri = call.getString("uri");
        String relPath = call.getString("path", "");
        if (treeUri == null) {
            call.reject("uri مطلوب");
            return;
        }
        try {
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUri));
            if (root == null) {
                call.reject("مجلد غير صالح");
                return;
            }
            DocumentFile dir = (relPath == null || relPath.length() == 0)
                ? root
                : findPath(root, relPath);
            if (dir == null || !dir.isDirectory()) {
                call.reject("المجلد غير موجود: " + relPath);
                return;
            }
            JSArray items = new JSArray();
            DocumentFile[] children = dir.listFiles();
            if (children != null) {
                for (DocumentFile c : children) {
                    JSObject it = new JSObject();
                    it.put("name", c.getName());
                    it.put("kind", c.isDirectory() ? "directory" : "file");
                    if (c.isFile()) it.put("size", c.length());
                    items.put(it);
                }
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("items", items);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("listDir: " + e.getMessage());
        }
    }

    @PluginMethod
    public void exists(PluginCall call) {
        String treeUri = call.getString("uri");
        String relPath = call.getString("path");
        if (treeUri == null || relPath == null) {
            call.reject("uri و path مطلوبان");
            return;
        }
        try {
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUri));
            DocumentFile f = root != null ? findPath(root, relPath) : null;
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("exists", f != null);
            ret.put("isDirectory", f != null && f.isDirectory());
            ret.put("isFile", f != null && f.isFile());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("exists: " + e.getMessage());
        }
    }


    @PluginMethod
    public void readBase64(PluginCall call) {
        String treeUri = call.getString("uri");
        String relPath = call.getString("path");
        if (treeUri == null || relPath == null) {
            call.reject("uri و path مطلوبان");
            return;
        }
        try {
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUri));
            if (root == null) {
                call.reject("مجلد غير صالح");
                return;
            }
            DocumentFile file = findPath(root, relPath);
            if (file == null || !file.isFile()) {
                call.reject("الملف غير موجود: " + relPath);
                return;
            }
            InputStream is = getContext().getContentResolver().openInputStream(file.getUri());
            if (is == null) {
                call.reject("تعذر قراءة الملف");
                return;
            }
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) >= 0) bos.write(buf, 0, n);
            is.close();
            String b64 = Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("data", b64);
            ret.put("path", relPath);
            ret.put("size", bos.size());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("readBase64: " + e.getMessage());
        }
    }

    @PluginMethod
    public void deletePath(PluginCall call) {
        String treeUri = call.getString("uri");
        String relPath = call.getString("path");
        if (treeUri == null || relPath == null) {
            call.reject("uri و path مطلوبان");
            return;
        }
        try {
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUri));
            DocumentFile f = root != null ? findPath(root, relPath) : null;
            boolean ok = f != null && f.delete();
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("deletePath: " + e.getMessage());
        }
    }


    private String folderDisplayName(Uri uri) {
        String name = null;
        try {
            DocumentFile df = DocumentFile.fromTreeUri(getContext(), uri);
            if (df != null) name = df.getName();
        } catch (Exception ignored) {}
        if (name == null || name.length() == 0) {
            name = uri.getLastPathSegment();
        }
        if (name == null) name = "مجلد";
        if (name.contains(":")) {
            String[] parts = name.split(":");
            name = parts[parts.length - 1];
        }
        if (name.contains("/")) {
            String[] parts = name.split("/");
            name = parts[parts.length - 1];
        }
        return name;
    }

    private List<String> splitPath(String rel) {
        List<String> parts = new ArrayList<>();
        if (rel == null) return parts;
        for (String p : rel.replace('\\', '/').split("/")) {
            if (p == null) continue;
            p = p.trim();
            if (p.length() == 0 || ".".equals(p) || "..".equals(p)) continue;
            parts.add(p);
        }
        return parts;
    }

    private DocumentFile findChild(DocumentFile parent, String name) {
        if (parent == null || name == null) return null;
        DocumentFile[] kids = parent.listFiles();
        if (kids == null) return null;
        for (DocumentFile k : kids) {
            if (name.equals(k.getName())) return k;
        }
        return null;
    }

    private DocumentFile findPath(DocumentFile root, String rel) {
        DocumentFile cur = root;
        for (String name : splitPath(rel)) {
            if (cur == null) return null;
            cur = findChild(cur, name);
        }
        return cur;
    }

    private DocumentFile ensurePath(DocumentFile root, String rel, boolean asDir) {
        DocumentFile cur = root;
        List<String> parts = splitPath(rel);
        for (int i = 0; i < parts.size(); i++) {
            String name = parts.get(i);
            boolean last = (i == parts.size() - 1);
            DocumentFile next = findChild(cur, name);
            if (next == null) {
                if (asDir || !last) {
                    next = cur.createDirectory(name);
                } else {
                    next = cur.createFile("application/octet-stream", name);
                }
            } else if (last && !asDir && next.isDirectory()) {
                return null;
            } else if (!last && next.isFile()) {
                return null;
            }
            if (next == null) return null;
            cur = next;
        }
        return cur;
    }

    private DocumentFile ensureFile(DocumentFile root, String relPath) {
        List<String> parts = splitPath(relPath);
        if (parts.isEmpty()) return null;
        DocumentFile cur = root;
        for (int i = 0; i < parts.size() - 1; i++) {
            String name = parts.get(i);
            DocumentFile next = findChild(cur, name);
            if (next == null) next = cur.createDirectory(name);
            if (next == null || !next.isDirectory()) return null;
            cur = next;
        }
        String fileName = parts.get(parts.size() - 1);
        DocumentFile file = findChild(cur, fileName);
        if (file != null && file.isFile()) return file;
        if (file != null && file.isDirectory()) return null;
        String mime = "application/octet-stream";
        if (fileName.endsWith(".json")) mime = "application/json";
        else if (fileName.endsWith(".txt")) mime = "text/plain";
        else if (fileName.endsWith(".png")) mime = "image/png";
        return cur.createFile(mime, fileName);
    }
}
