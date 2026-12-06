package com.ficbook.app

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.util.Log
import android.webkit.MimeTypeMap
import android.widget.EditText
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSession.PromptDelegate.AlertPrompt
import org.mozilla.geckoview.GeckoSession.PromptDelegate.BasePrompt
import org.mozilla.geckoview.GeckoSession.PromptDelegate.BeforeUnloadPrompt
import org.mozilla.geckoview.GeckoSession.PromptDelegate.ButtonPrompt
import org.mozilla.geckoview.GeckoSession.PromptDelegate.FilePrompt
import org.mozilla.geckoview.GeckoSession.PromptDelegate.PromptInstanceDelegate
import org.mozilla.geckoview.GeckoSession.PromptDelegate.PromptResponse
import org.mozilla.geckoview.GeckoSession.PromptDelegate.TextPrompt

internal class BrowserPrompts(private val activity: ComponentActivity) : GeckoSession.PromptDelegate {
    private data class DialogRequest(val prompt: BasePrompt, val result: GeckoResult<PromptResponse>, val dialog: AlertDialog)
    private val dialogs = mutableMapOf<BasePrompt, DialogRequest>()
    private var closed = false
    private data class FileRequest(val prompt: FilePrompt, val result: GeckoResult<PromptResponse>)
    private var pendingFile: FileRequest? = null
    private var filePickerBusy = false
    private val filePicker = activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        filePickerBusy = false
        val request = pendingFile ?: return@registerForActivityResult
        pendingFile = null
        val data = result.data
        val uris = mutableListOf<Uri>()
        data?.clipData?.let { clip -> for (i in 0 until clip.itemCount) uris.add(clip.getItemAt(i).uri) }
        if (uris.isEmpty()) data?.data?.let(uris::add)
        if (!closed && result.resultCode == Activity.RESULT_OK && uris.isNotEmpty() &&
            uris.all { it.scheme == "content" }) {
            val selected = if (request.prompt.type == FilePrompt.Type.SINGLE) arrayOf(uris.first()) else uris.toTypedArray()
            respond(request.prompt, request.result) { request.prompt.confirm(activity.applicationContext, selected) }
        } else respond(request.prompt, request.result) { request.prompt.dismiss() }
    }

    private fun respond(prompt: BasePrompt, result: GeckoResult<PromptResponse>, response: () -> PromptResponse) {
        if (prompt.isComplete()) return
        try { result.complete(response()) }
        catch (error: Exception) {
            Log.w("Ficbook", "Prompt response failed: " + error.javaClass.simpleName)
            if (!prompt.isComplete()) runCatching { result.complete(prompt.dismiss()) }
        }
        if (prompt.isComplete()) prompt.setDelegate(null)
    }

    private fun show(prompt: BasePrompt, result: GeckoResult<PromptResponse>, dialog: AlertDialog,
        cancel: () -> PromptResponse = { prompt.dismiss() }) {
        if (closed || activity.isFinishing || activity.isDestroyed) { respond(prompt, result, cancel); return }
        dialogs[prompt] = DialogRequest(prompt, result, dialog)
        prompt.setDelegate(object : PromptInstanceDelegate {
            override fun onPromptDismiss(prompt: BasePrompt) {
                dialogs.remove(prompt)?.dialog?.dismiss()
                respond(prompt, result, cancel)
            }
        })
        dialog.setOnCancelListener { respond(prompt, result, cancel) }
        dialog.setOnDismissListener { dialogs.remove(prompt); respond(prompt, result, cancel) }
        try { dialog.show() }
        catch (error: Exception) {
            dialogs.remove(prompt); respond(prompt, result, cancel)
            Log.w("Ficbook", "Prompt UI unavailable: " + error.javaClass.simpleName)
        }
    }

    override fun onAlertPrompt(session: GeckoSession, prompt: AlertPrompt): GeckoResult<PromptResponse> {
        val result = GeckoResult<PromptResponse>()
        show(prompt, result, AlertDialog.Builder(activity).setMessage(prompt.message)
            .setPositiveButton(android.R.string.ok) { _, _ -> respond(prompt, result) { prompt.dismiss() } }.create())
        return result
    }

    override fun onButtonPrompt(session: GeckoSession, prompt: ButtonPrompt): GeckoResult<PromptResponse> {
        val result = GeckoResult<PromptResponse>()
        show(prompt, result, AlertDialog.Builder(activity).setMessage(prompt.message)
            .setPositiveButton(android.R.string.ok) { _, _ -> respond(prompt, result) { prompt.confirm(ButtonPrompt.Type.POSITIVE) } }
            .setNegativeButton(android.R.string.cancel) { _, _ -> respond(prompt, result) { prompt.confirm(ButtonPrompt.Type.NEGATIVE) } }.create())
        return result
    }

    override fun onTextPrompt(session: GeckoSession, prompt: TextPrompt): GeckoResult<PromptResponse> {
        val result = GeckoResult<PromptResponse>()
        val input = EditText(activity).apply { setText(prompt.defaultValue ?: "") }
        show(prompt, result, AlertDialog.Builder(activity).setMessage(prompt.message).setView(input)
            .setPositiveButton(android.R.string.ok) { _, _ -> respond(prompt, result) { prompt.confirm(input.text.toString()) } }
            .setNegativeButton(android.R.string.cancel) { _, _ -> respond(prompt, result) { prompt.dismiss() } }.create())
        return result
    }

    override fun onBeforeUnloadPrompt(session: GeckoSession, prompt: BeforeUnloadPrompt): GeckoResult<PromptResponse> {
        val result = GeckoResult<PromptResponse>()
        show(prompt, result, AlertDialog.Builder(activity).setMessage("Покинуть страницу?")
            .setPositiveButton("Покинуть") { _, _ -> respond(prompt, result) { prompt.confirm(AllowOrDeny.ALLOW) } }
            .setNegativeButton("Остаться") { _, _ -> respond(prompt, result) { prompt.confirm(AllowOrDeny.DENY) } }.create(),
            cancel = { prompt.confirm(AllowOrDeny.DENY) })
        return result
    }

    override fun onFilePrompt(session: GeckoSession, prompt: FilePrompt): GeckoResult<PromptResponse> {
        val result = GeckoResult<PromptResponse>()
        if (closed || filePickerBusy || prompt.type == FilePrompt.Type.FOLDER) {
            respond(prompt, result) { prompt.dismiss() }; return result
        }
        val mimeTypes = prompt.mimeTypes?.mapNotNull { value ->
            if (value.contains('/')) value else MimeTypeMap.getSingleton().getMimeTypeFromExtension(value.removePrefix("."))
        }?.distinct().orEmpty()
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeTypes.singleOrNull() ?: "*/*"
            if (mimeTypes.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes.toTypedArray())
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, prompt.type == FilePrompt.Type.MULTIPLE)
        }
        pendingFile = FileRequest(prompt, result); filePickerBusy = true
        prompt.setDelegate(object : PromptInstanceDelegate {
            override fun onPromptDismiss(prompt: BasePrompt) {
                if (pendingFile?.prompt === prompt) pendingFile = null
                respond(prompt, result) { prompt.dismiss() }
            }
        })
        try { filePicker.launch(intent) }
        catch (_: Exception) {
            pendingFile = null; filePickerBusy = false
            respond(prompt, result) { prompt.dismiss() }
            Toast.makeText(activity, "Не удалось открыть выбор файла", Toast.LENGTH_SHORT).show()
        }
        return result
    }

    fun close() {
        closed = true
        pendingFile?.let { request -> respond(request.prompt, request.result) { request.prompt.dismiss() } }
        pendingFile = null
        val active = dialogs.values.toList(); dialogs.clear()
        active.forEach { entry ->
            entry.dialog.setOnDismissListener(null); entry.dialog.setOnCancelListener(null)
            respond(entry.prompt, entry.result) {
                val prompt = entry.prompt
                if (prompt is BeforeUnloadPrompt) prompt.confirm(AllowOrDeny.ALLOW) else prompt.dismiss()
            }
            entry.dialog.dismiss()
        }
        filePicker.unregister()
    }
}
