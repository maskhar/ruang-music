package com.carubra.ruangmusik.ui.main

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalContext
import com.carubra.ruangmusik.BuildConfig
import com.carubra.ruangmusik.data.ApiClient
import com.carubra.ruangmusik.data.SessionExpiredException
import com.carubra.ruangmusik.ui.theme.RuangMusikTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

private val lime = androidx.compose.ui.graphics.Color(0xFFC4E789)
private val muted = androidx.compose.ui.graphics.Color(0xFFAEB5A7)

@Composable
fun MainScreen() {
  val context = LocalContext.current
  val api = remember { ApiClient(context) }
  val scope = rememberCoroutineScope()
  var email by rememberSaveable { mutableStateOf("") }
  var password by rememberSaveable { mutableStateOf("") }
  var status by rememberSaveable { mutableStateOf("Memeriksa sesi") }
  var busy by rememberSaveable { mutableStateOf(false) }
  var authenticated by rememberSaveable { mutableStateOf(false) }
  var rooms by remember { mutableStateOf(emptyList<JSONObject>()) }
  var selectedRoomId by rememberSaveable { mutableStateOf("") }
  var snapshot by remember { mutableStateOf<JSONObject?>(null) }

  fun loadRooms() {
    val response = api.rooms().optJSONArray("rooms")
    rooms = response?.let { array -> (0 until array.length()).map { array.getJSONObject(it) } }.orEmpty()
    if (selectedRoomId.isBlank() || rooms.none { it.optString("id") == selectedRoomId }) {
      selectedRoomId = rooms.firstOrNull()?.optString("id", "default").orEmpty()
    }
  }
  fun runRequest(action: suspend () -> Unit) {
    if (busy) return
    scope.launch {
      busy = true
      try {
        withContext(Dispatchers.IO) { action() }
      } catch (error: SessionExpiredException) {
        authenticated = false
        rooms = emptyList()
        snapshot = null
        status = error.message ?: "Sesi berakhir. Masuk kembali."
      } catch (error: Exception) {
        status = error.message ?: "Koneksi gagal. Periksa jaringan lalu coba lagi."
      } finally {
        busy = false
      }
    }
  }

  LaunchedEffect(Unit) {
    runRequest {
      val session = api.session()
      if (session.optBoolean("authenticated")) {
        authenticated = true
        loadRooms()
        status = "Sesi aktif"
      } else status = "Masuk untuk membuka ruang"
    }
  }

  Scaffold(containerColor = MaterialTheme.colorScheme.background) { insets ->
    Column(
      Modifier.fillMaxSize().padding(insets).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 18.dp),
      verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
      BrandHeader()
      if (!authenticated) {
        LoginPanel(
          email = email,
          onEmailChange = { email = it },
          password = password,
          onPasswordChange = { password = it },
          status = status,
          busy = busy,
          onLogin = {
            val submittedEmail = email.trim()
            val submittedPassword = password
            password = ""
            runRequest {
              api.login(submittedEmail, submittedPassword)
              val session = api.session()
              check(session.optBoolean("authenticated")) { "Login belum terverifikasi. Periksa email dan password." }
              authenticated = true
              loadRooms()
              status = "Berhasil masuk"
            }
          },
        )
      } else {
        Text("RUANG SAYA", style = MaterialTheme.typography.labelSmall, color = lime, letterSpacing = 1.5.sp, fontWeight = FontWeight.Bold)
        if (rooms.isEmpty()) {
          InfoCard(title = "Belum ada ruang", body = "Akun ini belum memiliki ruang yang dapat diakses.")
        } else {
          rooms.forEach { room ->
            RoomCard(
              room = room,
              selected = selectedRoomId == room.optString("id"),
              busy = busy,
              onOpen = {
                val id = room.optString("id", "default")
                selectedRoomId = id
                runRequest {
                  snapshot = api.state(id)
                  status = "Status ruang diperbarui"
                }
              },
            )
          }
        }
        snapshot?.let { state -> StateSummary(state) }
        TextButton(
          enabled = !busy,
          onClick = { runRequest { api.logout(); authenticated = false; rooms = emptyList(); snapshot = null; status = "Keluar" } },
          modifier = Modifier.fillMaxWidth().height(48.dp),
        ) { Text("Keluar dari akun", color = muted) }
      }
      PlaybackNote()
      Text("CARUBRA  ·  ANDROID v${BuildConfig.VERSION_NAME}", color = muted, style = MaterialTheme.typography.labelSmall, letterSpacing = 1.sp)
    }
  }
}

@Composable
private fun BrandHeader() {
  Row(verticalAlignment = Alignment.CenterVertically) {
    Box(Modifier.size(38.dp).background(MaterialTheme.colorScheme.primaryContainer, RoundedCornerShape(11.dp)), contentAlignment = Alignment.Center) {
      EqualizerMark()
    }
    Spacer(Modifier.width(10.dp))
    Text("ruang", color = MaterialTheme.colorScheme.onSurface, fontSize = 21.sp, fontWeight = FontWeight.Bold)
    Text("musik", color = lime, fontSize = 21.sp, fontWeight = FontWeight.Bold)
    Spacer(Modifier.weight(1f))
    Text("CARUBRA", color = muted, fontSize = 10.sp, letterSpacing = 1.4.sp)
  }
}

@Composable
private fun LoginPanel(
  email: String,
  onEmailChange: (String) -> Unit,
  password: String,
  onPasswordChange: (String) -> Unit,
  status: String,
  busy: Boolean,
  onLogin: () -> Unit,
) {
  Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
    Spacer(Modifier.height(8.dp))
    Text("Satu ruang.\nSelera bersama.", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, lineHeight = 36.sp)
    Text("Masuk untuk melihat ruang musik dan status antreannya.", color = muted, style = MaterialTheme.typography.bodyMedium)
    Card(
      colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
      shape = RoundedCornerShape(16.dp),
      modifier = Modifier.fillMaxWidth(),
    ) {
      Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("AKUN RUANG MUSIK", color = lime, style = MaterialTheme.typography.labelSmall, letterSpacing = 1.2.sp, fontWeight = FontWeight.Bold)
        OutlinedTextField(
          value = email,
          onValueChange = onEmailChange,
          label = { Text("Email (opsional untuk akun utama)") },
          singleLine = true,
          modifier = Modifier.fillMaxWidth(),
          shape = RoundedCornerShape(10.dp),
          colors = fieldColors(),
        )
        OutlinedTextField(
          value = password,
          onValueChange = onPasswordChange,
          label = { Text("Password") },
          singleLine = true,
          visualTransformation = PasswordVisualTransformation(),
          modifier = Modifier.fillMaxWidth(),
          shape = RoundedCornerShape(10.dp),
          colors = fieldColors(),
        )
        if (status !in listOf("Memeriksa sesi", "Masuk untuk membuka ruang")) {
          Text(status, color = if (status.startsWith("Berhasil")) lime else MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        Button(
          onClick = onLogin,
          enabled = !busy && password.isNotBlank(),
          modifier = Modifier.fillMaxWidth().height(50.dp),
          shape = RoundedCornerShape(10.dp),
          colors = ButtonDefaults.buttonColors(containerColor = lime, contentColor = MaterialTheme.colorScheme.onPrimary),
        ) {
          if (busy) CircularProgressIndicator(Modifier.size(18.dp), color = MaterialTheme.colorScheme.onPrimary, strokeWidth = 2.dp)
          else Text("Masuk ke Ruang Musik", fontWeight = FontWeight.SemiBold)
        }
      }
    }
    Text("Login Spotify dilakukan terpisah melalui pengaturan ruang.", color = muted, style = MaterialTheme.typography.bodySmall)
  }
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
  focusedBorderColor = lime,
  focusedLabelColor = lime,
  cursorColor = lime,
)

@Composable
private fun RoomCard(room: JSONObject, selected: Boolean, busy: Boolean, onOpen: () -> Unit) {
  val id = room.optString("id", "default")
  val ready = !room.isNull("groupId") && room.optString("groupId").isNotBlank() && room.optBoolean("spotifyConnected")
  val playing = room.optBoolean("isPlaying")
  Card(
    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
    shape = RoundedCornerShape(14.dp),
    modifier = Modifier.fillMaxWidth(),
  ) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(40.dp).background(MaterialTheme.colorScheme.primaryContainer, RoundedCornerShape(11.dp)), contentAlignment = Alignment.Center) {
          EqualizerMark()
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
          Text(room.optString("name", id), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
          Text(roleLabel(room.optString("role")), color = muted, style = MaterialTheme.typography.bodySmall)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          Box(Modifier.size(8.dp).background(if (ready) lime else androidx.compose.ui.graphics.Color(0xFFE2C778), CircleShape))
          Text(if (ready) "Siap" else "Persiapan", color = if (ready) lime else androidx.compose.ui.graphics.Color(0xFFE2C778), style = MaterialTheme.typography.labelSmall)
        }
      }
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        StatusPill(if (room.optBoolean("spotifyConnected")) "Spotify tersambung" else "Spotify belum tersambung")
        StatusPill(if (room.optBoolean("playerConnected")) "Player aktif" else "Player browser belum aktif")
      }
      room.optJSONObject("currentTrack")?.let { track ->
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
          Text(if (playing) "SEDANG DIPUTAR" else "LAGU TERAKHIR", color = lime, style = MaterialTheme.typography.labelSmall, letterSpacing = 1.sp)
          Text(track.optString("title"), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
          Text(track.optString("artist"), color = muted, style = MaterialTheme.typography.bodySmall)
        }
      }
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text("${room.optInt("queuedCount")} request menunggu", color = muted, style = MaterialTheme.typography.bodySmall)
        Spacer(Modifier.weight(1f))
        Button(
          onClick = onOpen,
          enabled = !busy,
          shape = RoundedCornerShape(9.dp),
          colors = ButtonDefaults.buttonColors(containerColor = if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant),
        ) { Text(if (selected) "Perbarui" else "Buka ruang", color = MaterialTheme.colorScheme.onSurface) }
      }
    }
  }
}

@Composable
private fun StatusPill(label: String) {
  Text(label, modifier = Modifier.background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 7.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelSmall)
}

@Composable
private fun StateSummary(state: JSONObject) {
  val current = state.optJSONObject("current")
  InfoCard(
    title = "Status antrean",
    body = current?.let { "${it.optString("title")} · ${it.optString("artist")}" } ?: "Belum ada request aktif.",
  )
}

@Composable
private fun PlaybackNote() {
  Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer), shape = RoundedCornerShape(12.dp)) {
    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
      Text("PLAYER BROWSER", color = lime, style = MaterialTheme.typography.labelSmall, letterSpacing = 1.2.sp, fontWeight = FontWeight.Bold)
      Text("Audio Spotify tetap keluar dari browser player. APK ini untuk dashboard dan remote control.", color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodySmall)
    }
  }
}

@Composable
private fun InfoCard(title: String, body: String) {
  Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
      Text(body, color = muted, style = MaterialTheme.typography.bodyMedium)
    }
  }
}

private fun roleLabel(role: String): String = when (role) {
  "owner" -> "Pemilik ruang"
  "operator" -> "Operator"
  "member" -> "Anggota"
  else -> "Ruang musik"
}

@Composable
private fun EqualizerMark() {
  Canvas(Modifier.size(20.dp)) {
    val barWidth = size.width / 6f
    val heights = listOf(0.42f, 0.78f, 0.58f, 1f)
    heights.forEachIndexed { index, fraction ->
      val left = size.width * (0.08f + index * 0.27f)
      val height = size.height * fraction
      drawRoundRect(
        color = lime,
        topLeft = androidx.compose.ui.geometry.Offset(left, (size.height - height) / 2),
        size = androidx.compose.ui.geometry.Size(barWidth, height),
        cornerRadius = androidx.compose.ui.geometry.CornerRadius(barWidth, barWidth),
      )
    }
  }
}

@Preview(showBackground = true, name = "Login · mobile")
@Composable
private fun MainScreenPreview() {
  RuangMusikTheme {
    Column(Modifier.background(MaterialTheme.colorScheme.background).padding(20.dp)) {
      BrandHeader()
      Spacer(Modifier.height(28.dp))
      LoginPanel("", {}, "", {}, "Masuk untuk membuka ruang", false, {})
    }
  }
}
