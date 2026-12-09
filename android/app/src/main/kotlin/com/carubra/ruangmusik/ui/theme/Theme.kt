package com.carubra.ruangmusik.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val CarubraColors = darkColorScheme(
  primary = Color(0xFFC4E789),
  onPrimary = Color(0xFF1B2413),
  primaryContainer = Color(0xFF29371F),
  onPrimaryContainer = Color(0xFFECF8D8),
  secondary = Color(0xFFD0D8C7),
  onSecondary = Color(0xFF1B1E18),
  background = Color(0xFF10120F),
  onBackground = Color(0xFFEFF1E9),
  surface = Color(0xFF171B15),
  onSurface = Color(0xFFEFF1E9),
  surfaceVariant = Color(0xFF23291F),
  onSurfaceVariant = Color(0xFFBEC7B4),
  outline = Color(0xFF414A39),
  error = Color(0xFFFFB4A5),
)

@Composable
fun RuangMusikTheme(content: @Composable () -> Unit) {
  MaterialTheme(
    colorScheme = CarubraColors,
    typography = Typography,
    content = content,
  )
}
