/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

// Package buildinfo contains values set by the build system.
package buildinfo

// Version is set from the nearest Git tag or commit by Makefile builds.
var Version = "dev"
