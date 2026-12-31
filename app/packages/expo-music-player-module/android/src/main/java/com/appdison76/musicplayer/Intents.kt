package com.appdison76.musicplayer

import android.content.Intent
import android.os.Parcelable

@Suppress("DEPRECATION") // 형을 적어 주는 새 방법은 안드로이드 13에서 오류가 있다
internal inline fun <reified T : Parcelable> Intent.parcel(name: String): T? = getParcelableExtra<Parcelable>(name) as? T

@Suppress("DEPRECATION")
internal inline fun <reified T : Parcelable> Intent.parcels(name: String): List<T> = getParcelableArrayListExtra<Parcelable>(name).orEmpty().filterIsInstance<T>()
