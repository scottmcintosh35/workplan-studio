# Optional .mpp reader

Workplan Studio opens Microsoft Project **XML** files on its own. To also open binary **.mpp** files, the server needs a small Java helper built on the open-source [MPXJ](https://www.mpxj.org/) library. It isn't included in the release because MPXJ and a Java runtime have their own licenses (MPXJ is LGPL-2.1) and add about 100 MB.

## Set it up

1. Download the MPXJ distribution (version 16 or later; the helper uses the `org.mpxj` package names) from <https://github.com/joniles/mpxj/releases> and extract it.
2. Get a Java runtime (17 or later), for example the Eclipse Temurin JRE zip from <https://adoptium.net>.
3. Create the folder `C:\Program Files\WorkplanStudio\MPPReader-16.10` (the site looks for exactly this name, beside the `site` folder) with this layout:

   ```text
   MPPReader-16.10\
     jre\bin\java.exe        (the extracted Java runtime)
     mpxj\lib\*.jar          (mpxj.jar and the jars from MPXJ's lib folder)
     MeridianMpp.class       (compiled from MeridianMpp.java in this folder)
   ```

4. Compile the helper with a JDK: `javac -cp "mpxj\lib\*" MeridianMpp.java`, and copy `MeridianMpp.class` into `MPPReader-16.10`. To use another folder name, change it in `site\open-mpp.aspx`.

Keep the MPXJ and Java license files with the files you install. Until the reader is set up, opening a `.mpp` file tells the user it isn't available.
