package com.carubra.ruangmusik

import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import com.google.androidbrowserhelper.trusted.TwaLauncher

private const val START_URL = "https://dev-ruangmusic.carubra.com/?app=player"

class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    TwaLauncher(this).launch(Uri.parse(START_URL))
    finish()
  }
}
