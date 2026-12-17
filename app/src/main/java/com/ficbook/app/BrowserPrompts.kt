package com.ficbook.app

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.util.Log
import android.view.ContextThemeWrapper
import android.view.View
import android.view.ViewGroup
import android.webkit.MimeTypeMap
import androidx.activity.ComponentActivity
import androidx.appcompat.app.AlertDialog
import androidx.activity.result.contract.ActivityResultContracts
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.snackbar.Snackbar
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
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

internal class AppMessages(private val activity: ComponentActivity) {
    private val context: ContextThemeWrapper get() {
        val configuration = android.content.res.Configuration(activity.resources.configuration)
        configuration.fontScale *= App.uiScale()
        return ContextThemeWrapper(activity, R.style.Theme_Ficbook_Messages).apply {
            applyOverrideConfiguration(configuration)
        }
    }
    private var snackbar: Snackbar? = null
    private var closed = false

    fun dialog(): MaterialAlertDialogBuilder = MaterialAlertDialogBuilder(context)

    fun show(text: String, long: Boolean = false) {
        if (closed || activity.isFinishing || activity.isDestroyed) return
        val root = activity.findViewById<View>(android.R.id.content) ?: return
        if (!root.isAttachedToWindow) return
        snackbar?.dismiss()
        snackbar = Snackbar.make(context, root, text, if (long) Snackbar.LENGTH_LONG else Snackbar.LENGTH_SHORT)
            .setTextMaxLines(4).setTextColor(Color.parseColor("#E6E1E5"))
        snackbar?.view?.let { view ->
            (view.layoutParams as? ViewGroup.MarginLayoutParams)?.let { params ->
                params.bottomMargin += (80 * activity.resources.displayMetrics.density).toInt()
                view.layoutParams = params
            }
        }
        snackbar?.show()
    }

    fun close() { closed = true; snackbar?.dismiss(); snackbar = null }
}

internal class BrowserPrompts(private val activity: ComponentActivity, private val onChanged: () -> Unit = {}, private val canShow: (GeckoSession) -> Boolean = { true }, private val messages: AppMessages = AppMessages(activity)) : GeckoSession.PromptDelegate {
    private data class DialogRequest(val prompt: BasePrompt, val result: GeckoResult<PromptResponse>, val dialog: AlertDialog)
    private val dialogs = mutableMapOf<BasePrompt, DialogRequest>()
    private var closed = false
    private data class FileRequest(val prompt: FilePrompt, val result: GeckoResult<PromptResponse>)
    private var pendingFile: FileRequest? = null
    private var filePickerBusy = false
    val hasActivePrompt: Boolean get() = dialogs.isNotEmpty() || filePickerBusy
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
        onChanged()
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
        dialog.setOnDismissListener { dialogs.remove(prompt); respond(prompt, result, cancel); onChanged() }
        try { dialog.show(); onChanged() }
        catch (error: Exception) {
            dialogs.remove(prompt); respond(prompt, result, cancel)
            Log.w("Ficbook", "Prompt UI unavailable: " + error.javaClass.simpleName)
            onChanged()
        }
    }

    override fun onAlertPrompt(session: GeckoSession, prompt: AlertPrompt): GeckoResult<PromptResponse> {
        if (!canShow(session)) return GeckoResult.fromValue(prompt.dismiss())
        val result = GeckoResult<PromptResponse>()
        show(prompt, result, messages.dialog().setMessage(prompt.message)
            .setPositiveButton(android.R.string.ok) { _, _ -> respond(prompt, result) { prompt.dismiss() } }.create())
        return result
    }

    override fun onButtonPrompt(session: GeckoSession, prompt: ButtonPrompt): GeckoResult<PromptResponse> {
        if (!canShow(session)) return GeckoResult.fromValue(prompt.dismiss())
        val result = GeckoResult<PromptResponse>()
        show(prompt, result, messages.dialog().setMessage(prompt.message)
            .setPositiveButton(android.R.string.ok) { _, _ -> respond(prompt, result) { prompt.confirm(ButtonPrompt.Type.POSITIVE) } }
            .setNegativeButton(android.R.string.cancel) { _, _ -> respond(prompt, result) { prompt.confirm(ButtonPrompt.Type.NEGATIVE) } }.create())
        return result
    }

    override fun onTextPrompt(session: GeckoSession, prompt: TextPrompt): GeckoResult<PromptResponse> {
        if (!canShow(session)) return GeckoResult.fromValue(prompt.dismiss())
        val result = GeckoResult<PromptResponse>()
        val builder = messages.dialog()
        val field = TextInputLayout(builder.context).apply {
            boxBackgroundMode = TextInputLayout.BOX_BACKGROUND_OUTLINE
            val padding = (24 * resources.displayMetrics.density).toInt()
            setPadding(padding, 0, padding, 0)
        }
        val input = TextInputEditText(field.context).apply { setText(prompt.defaultValue ?: "") }
        field.addView(input, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        show(prompt, result, builder.setMessage(prompt.message).setView(field)
            .setPositiveButton(android.R.string.ok) { _, _ -> respond(prompt, result) { prompt.confirm(input.text.toString()) } }
            .setNegativeButton(android.R.string.cancel) { _, _ -> respond(prompt, result) { prompt.dismiss() } }.create())
        return result
    }

    override fun onBeforeUnloadPrompt(session: GeckoSession, prompt: BeforeUnloadPrompt): GeckoResult<PromptResponse> {
        if (!canShow(session)) return GeckoResult.fromValue(prompt.confirm(AllowOrDeny.ALLOW))
        val result = GeckoResult<PromptResponse>()
        show(prompt, result, messages.dialog().setMessage("Покинуть страницу?")
            .setPositiveButton("Покинуть") { _, _ -> respond(prompt, result) { prompt.confirm(AllowOrDeny.ALLOW) } }
            .setNegativeButton("Остаться") { _, _ -> respond(prompt, result) { prompt.confirm(AllowOrDeny.DENY) } }.create(),
            cancel = { prompt.confirm(AllowOrDeny.DENY) })
        return result
    }

    override fun onFilePrompt(session: GeckoSession, prompt: FilePrompt): GeckoResult<PromptResponse> {
        if (!canShow(session)) return GeckoResult.fromValue(prompt.dismiss())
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
            messages.show("Не удалось открыть выбор файла")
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
        messages.close()
    }
}
